package org.thinkpol.android;

import android.os.ParcelFileDescriptor;
import org.thinkpol.android.IHolder;
import org.thinkpol.android.IReply;

/** The core as the window and the holder see it. */
interface ICore {
    /** The agent's local API: LocalService's methods by name, in protobuf's JSON. */
    oneway void call(String method, String request, IReply to);
    /** A stream, which is `to`'s until unwatch, its end, or the end of the caller's process. */
    oneway void watch(String method, String request, IReply to);
    oneway void unwatch(IReply to);

    /** The VPN there is and its TUN, for a holder that has started again: empty and null for none. */
    String vpn();
    ParcelFileDescriptor tun();
    oneway void attach(IHolder holder);
    /** The phone's network without the VPN, by Android's name for it; empty for none. */
    oneway void network(String name, String address, String gateway, String resolvers);
    /** Whether the phone rests, its screen off. If so, `may` ends once it may sleep. */
    oneway void rest(boolean resting, IReply may);
}
