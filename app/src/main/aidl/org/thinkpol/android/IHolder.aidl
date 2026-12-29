package org.thinkpol.android;

import android.os.ParcelFileDescriptor;

/** The holder as the core sees it. */
interface IHolder {
    /** The TUN of the VPN that `vpn` describes: the one there is if it was made so, or else a new one. */
    ParcelFileDescriptor setUp(String vpn);
    void takeDown();
    /** Sites go another way from now on: apps should ask for their names again, and open new connections. */
    oneway void sitesChanged();
}
