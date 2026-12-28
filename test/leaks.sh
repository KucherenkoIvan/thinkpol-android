# What leaves the phone around the VPN while a part of the app dies or the VPN changes, on an
# emulator, as root (`make test-device`). The app is in a space, connected, in mode tunnel.
# Its window's process is killed first: with a window bound, less dies.
# A new socket every half a millisecond or so sends to port 9 of an address, and tcpdump counts
# what goes out of any interface but the TUN. Arguments: which checks; without any,
# all but `space`, for which the phone has to be in two.
cd /data/local/tmp || exit 1
P=org.thinkpol.android; API=/data/data/$P/agent/api/api.sock; TO=192.0.2.9; EVERY=500; FAILED=0

fail() { echo "  FAILED: $1"; FAILED=1; }

# leak <seconds> <name> <most packets allowed, or -> <command run 2 s in>
leak() {
  timeout $(($1 + 1)) tcpdump -n -tt -l -i any udp port 9 >cap 2>/dev/null </dev/null &
  sleep 0.5
  su 2000 /data/local/tmp/burst "$1" $TO $EVERY >sent </dev/null &
  sleep 2
  eval "$4"
  wait
  grep -v ' tun[0-9]' cap | grep ' Out ' >clear
  n=$(wc -l <clear)
  echo "$2: $(cat sent), $n in the clear$(awk 'NR==1{f=$1} {l=$1} END{if(NR) printf ", over %.0f ms", (l-f)*1000}' clear)"
  [ "$3" = - ] || [ "$n" -le "$3" ] || fail "at most $3"
  timeout 60 sh -c "until ping -c1 -W1 1.1.1.1 >/dev/null 2>&1; do sleep 0.2; done" || fail "no way out after it"
}
died() { kill -9 $(for p in "$@"; do pidof $P:$p; done); }

ip link | grep -q ' tun[0-9]' || { echo "the app isn't connected"; exit 1; }
input keyevent HOME
for check in ${*:-nothing core holder direct vpn site mode update off both}; do
  window=$(pidof $P) && kill -9 $window
  case $check in
  nothing) leak 5 "nothing happens" 0 : ;;
  core) leak 7 "the core killed" 0 'died core' ;;
  holder) leak 8 "the holder killed" 0 'died holder' ;;
  direct) leak 7 "an address that goes direct, and does no more" 0 "./thinkpol address -socket $API 192.0.2.77 direct >/dev/null; sleep 1; ./thinkpol address -socket $API 192.0.2.77 remove >/dev/null" ;;
  # Android leaves a range as large as this one outside, until a new VPN without it.
  vpn) ./thinkpol address -socket $API 240.0.0.0/4 direct >/dev/null
    ./thinkpol disconnect -socket $API >/dev/null; ./thinkpol connect -socket $API >/dev/null; sleep 2
    leak 7 "a new VPN, for a range that goes direct no more" - "./thinkpol address -socket $API 240.0.0.0/4 remove >/dev/null" ;;
  # A site that goes into the tunnel while the rest of the internet goes direct and doesn't.
  # Its real address is direct then; what is sent to the address that stands for it isn't.
  site) SITE=${SITE:-example.net}
    ./thinkpol address -socket $API $SITE tunnel >/dev/null
    for i in 1 2 3 4 5; do TO=$(ping -c1 -W1 $SITE 2>/dev/null | sed -n '1s/^PING [^ ]* (\([0-9.]*\)).*/\1/p'); [ "$TO" ] && break; sleep 1; done
    case $TO in 24[0-7].*) ;; *) fail "$SITE is at '$TO', which isn't the phone's own" ;; esac
    leak 7 "a site in the tunnel, and all addresses direct for a second" 0 "./thinkpol address -socket $API 0.0.0.0/0 direct >/dev/null; sleep 1; ./thinkpol address -socket $API 0.0.0.0/0 remove >/dev/null"
    leak 7 "a site in the tunnel, the core killed" 0 'died core'
    leak 7 "a site in the tunnel no more by a rule, its address kept" 0 "./thinkpol address -socket $API $SITE remove >/dev/null"
    TO=192.0.2.9 ;;
  mode) TO=100.64.0.1; leak 8 "mode lan and back, to a node" - "./thinkpol mode -socket $API lan >/dev/null; sleep 1; ./thinkpol mode -socket $API tunnel >/dev/null"
    TO=192.0.2.9 ;;
  # There and back. Android puts one space's VPN in place of the other's.
  space) for id in $(./thinkpol spaces -socket $API | sed '/active$/d' | grep -oE '[0-9a-f]{32}' | head -1) $(./thinkpol spaces -socket $API | grep 'active$' | grep -oE '[0-9a-f]{32}'); do
      leak 9 "a switch to the space $id" - "./thinkpol space -socket $API $id >/dev/null"
    done ;;
  update) cp "$(pm path $P | cut -d: -f2)" app.apk
    leak 15 "the app updated" - "pm install -r /data/local/tmp/app.apk >/dev/null"
    rm app.apk ;;
  off) leak 7 "a second without the VPN, as a control" - "./thinkpol disconnect -socket $API >/dev/null; sleep 1; ./thinkpol connect -socket $API >/dev/null" ;;
  # Fewer: the emulator's own NAT breaks down under thousands that leave it in the clear.
  both) EVERY=5000; leak 17 "the core and the holder killed" - 'died core holder'
    EVERY=500 ;;
  esac
done
exit $FAILED
