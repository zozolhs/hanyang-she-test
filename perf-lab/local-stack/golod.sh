#!/bin/bash
cd /opt/lab; ./newdb.sh load_c lab10k; RTT=0 bash up.sh load_c /home/user/hanyang-she-test 14; ./runload.sh new 14 load_c
