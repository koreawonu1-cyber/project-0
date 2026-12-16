#!/bin/bash
F=$1; T=$2; O=$3; span=$(( (T-F+4)/4 ))
for k in 0 1 2 3; do a=$((F+k*span)); b=$((a+span-1)); [ $b -gt $T ] && b=$T; bun "$(dirname $0)/pool.ts" $a $b $O.p$k.json & done; wait
node -e "const fs=require('fs');let r=[];for(const k of [0,1,2,3]){const f='$O.p'+k+'.json';if(fs.existsSync(f)){r=r.concat(JSON.parse(fs.readFileSync(f)));fs.unlinkSync(f)}}fs.writeFileSync('$O.json',JSON.stringify(r))"
