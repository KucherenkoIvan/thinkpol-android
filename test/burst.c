// burst <seconds> <IPv4 address> <microseconds>: a UDP packet to its port 9 from a new socket, that often.
#include <arpa/inet.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <unistd.h>

int main(int argc, char **argv) {
    struct sockaddr_in to = {.sin_family = AF_INET, .sin_port = htons(9)};
    if (argc != 4 || inet_pton(AF_INET, argv[2], &to.sin_addr) != 1) return 2;
    int sent = 0, refused = 0;
    for (time_t end = time(0) + atoi(argv[1]); time(0) < end; usleep(atoi(argv[3]))) {
        int s = socket(AF_INET, SOCK_DGRAM, 0);
        if (sendto(s, "", 1, 0, (struct sockaddr *)&to, sizeof to) < 0) refused++; else sent++;
        close(s);
    }
    printf("new sockets: %d sent, %d refused\n", sent, refused);
}
