#!/bin/sh
# Only run inside a disposable --network none container. RFC 5737 addresses only.
set -eu
test -z "$(ls /sys/class/net | grep -vE '^(lo|sit0)$' || true)"
test -z "$(ip route show)"
ip link add name mock0 type bridge
ip link set mock0 up
ip link add name mac0 link mock0 type macvlan
ip link set mac0 up
ip addr add 192.0.2.10/24 dev mac0
ip link add name old0 type bridge
ip link set old0 up
ip addr add 198.51.100.2/24 dev old0
ip route add default via 198.51.100.1 dev old0
ip route get 203.0.113.10 | grep -F "via 198.51.100.1 dev old0"
ip route add 198.51.100.0/24 dev old0 table 101
ip route add default via 198.51.100.1 dev old0 table 101
ip rule add pref 101 from 198.51.100.2/32 lookup 101
ip route replace default via 192.0.2.1 dev mac0
ip route get 203.0.113.10 | grep -F "via 192.0.2.1 dev mac0"
ip route get 192.0.2.77 from 198.51.100.2 | grep -F "via 198.51.100.1 dev old0"
ip route get 198.51.100.1 | grep -F "dev old0"
ip route replace default via 198.51.100.1 dev old0
ip rule del pref 101
ip link del mac0
ip route get 203.0.113.10 | grep -F "via 198.51.100.1 dev old0"
ip link del old0
ip link del mock0
test -z "$(ip route show)"
echo 'PASS: original route, separate outbound route, legacy replies, rollback'
