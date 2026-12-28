// burst <seconds>: a UDP packet to 192.0.2.9:9 from a new socket every half a millisecond.
#include <arpa/inet.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <unistd.h>

int main(int argc, char **argv) {
    struct sockaddr_in to = {.sin_family = AF_INET, .sin_port = htons(9)};
    inet_pton(AF_INET, "192.0.2.9", &to.sin_addr);
    int sent = 0, refused = 0;
    for (time_t end = time(0) + (argc > 1 ? atoi(argv[1]) : 1); time(0) < end; usleep(500)) {
        int s = socket(AF_INET, SOCK_DGRAM, 0);
        if (sendto(s, "", 1, 0, (struct sockaddr *)&to, sizeof to) < 0) refused++; else sent++;
        close(s);
    }
    printf("new sockets: %d sent, %d refused\n", sent, refused);
}
