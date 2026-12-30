# Security

Report a hole privately: on this repository's page on GitHub open the **Security** tab and press **Report a vulnerability**. Only the maintainer sees it. Please don't open an issue for it.

Say what you did, what happened, on which system, and on which commit or version. Leave out private keys, join links and addresses of machines that aren't yours.

## What counts

- traffic that leaves around the VPN in a way that [How it works](docs/how-it-works.md) doesn't name
- another app that controls the VPN, or reads its keys
- a join link that does something before its member agreed to it
- keys, join links or public addresses in a saved report, a notification or Android's log

Not a security hole, because it is known and written down: what the project says it [doesn't hide](https://github.com/KucherenkoIvan/thinkpol-vpn#what-it-hides-and-what-it-doesnt), and what somebody can do who already is root or administrator on the machine. More gaps are known than that page names. If yours is one of them, the answer says so.

If you aren't sure, report it. If it belongs to another repository of the project, it is moved there.

## What to expect

This is a personal project. Every report is read, but there is no promised time for an answer or a fix, and no reward. Only the newest commit of the `main` branch gets fixes.
