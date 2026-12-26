#!/bin/bash
# runbase.sh TAG BASE592 BASE10k BASE20k
cd /opt/lab; A=index.html,risk.html,roster.html,dashboard.html,ehs-preview.html,safety_menu.html,health_menu.html,health_check.html,health_followup.html,nonconformity.html,recurrence.html,performance.html
B='performance-detail.html?type=accident,statistics.html,community.html,weather.html,law.html,national-law.html,kosha-resources.html,site-standards.html,safety-library.html,theme-check.html,onepage-integrated.html'
C=index.html,risk.html,roster.html,dashboard.html
(N=3 node pages.mjs $1-592a 2 $2 "$A" > work/$1-592a.txt 2>&1; N=3 MOB=1 node pages.mjs $1-592m 2 $2 "index.html,risk.html,roster.html,dashboard.html,health_check.html,statistics.html" > work/$1-592m.txt 2>&1) &
(N=3 node pages.mjs $1-592b 3 $2 "$B" > work/$1-592b.txt 2>&1; N=3 node pages.mjs $1-10k 2 $3 $C > work/$1-10k.txt 2>&1;N=3 node pages.mjs $1-20k 2 $4 $C > work/$1-20k.txt 2>&1) &
wait; echo done > work/$1.done
