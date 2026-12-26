#!/bin/bash
# runload.sh TAG BASE DB [scenarios] [users] [sec]
cd /opt/lab; bash fresh.sh $3 >/dev/null
node load.mjs $1 $2 $3 ${5:-1,5,10,25,50,100} ${4:-all} ${6:-3} >> work/load-$1.txt 2>&1; echo done > work/load-$1.done
