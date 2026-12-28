package org.thinkpol.android;

/** What a call or a stream answers. Errors are the JSON of the agent's mobile.Core.Call. */
oneway interface IReply {
    /** A call's answer, or a stream's next message. */
    void next(String message);
    /** A call's refusal, or a stream's end, empty for a clean one. */
    void end(String error);
}
