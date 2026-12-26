#!/bin/bash
# up.sh DB ROOT BASE
pkill -f "stack.mjs $3 x"
rm -f /tmp/stack-err*$3.log
(DB=$1 ROOT=$2 BASE=$3 setsid nohup node /opt/lab/stack.mjs $3 x > /tmp/stack$3.log 2>&1 &)
for i in $(seq 60); do [ "$(for n in $(seq 0 18); do (echo > /dev/tcp/127.0.0.1/$((9100+$3*20+n))) 2>/dev/null && echo 1; done | wc -l)" = 19 ] && break; sleep 0.5; done; echo ready after $i
