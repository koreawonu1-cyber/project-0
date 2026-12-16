#!/bin/bash
# par.sh <from> <to> <outprefix>  -> 4 parallel shards merged into <outprefix>.json
F=$1; T=$2; O=$3; N=4; span=$(( (T-F+1+N-1)/N ))
for k in 0 1 2 3; do a=$((F+k*span)); b=$((a+span-1)); [ $b -gt $T ] && b=$T; bun "$(dirname $0)/run.ts" $a $b $O.part$k.json & done; wait
node -e "const fs=require('fs');let r=[];for(const k of [0,1,2,3]){const f='$O.part'+k+'.json';if(fs.existsSync(f)){r=r.concat(JSON.parse(fs.readFileSync(f)));fs.unlinkSync(f)}}r.sort((a,b)=>a.seed-b.seed);fs.writeFileSync('$O.json',JSON.stringify(r))"
