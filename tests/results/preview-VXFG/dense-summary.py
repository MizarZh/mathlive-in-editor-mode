from statistics import median
from pathlib import Path
from math import ceil
import sys,json,gzip
data=Path(sys.argv[1])
with (gzip.open if data.suffix=='.gz' else open)(data,'rt') as stream: rows=list(map(json.loads,stream))
print(len(rows),'rows')
table={(r['run'],r['stage'],r['rep']):r for r in rows}
for stage in ['open','return']:
 print(stage,'group n ready p95 first settled peak widget count mounted task style layout cpu mem matches')
 for mode in range(4):
  g=[r for r in rows if r['run']==mode and r['stage']==stage and (0,stage,r['rep']) in table]
  base=[table[0,stage,r['rep']] for r in g]
  if not g:continue
  metrics=[median(r[k] for r in g) for k in ['ready','first','settled','peak','widget','count','mounted']]
  metrics.insert(1,sorted(r['ready'] for r in g)[ceil(.95*len(g))-1])
  metrics += [median(r['metrics'][k] for r in g) for k in ('TaskDuration','RecalcStyleDuration','LayoutDuration')]
  metrics += [median(r['pressure'][k] for r in g) for k in ('cpu','memory')]
  print(mode,len(g),*(round(x,1) for x in metrics),sum(a['html']==b['html'] and a['boxes']==b['boxes'] for a,b in zip(base,g)), 'earlier',sum(a['ready']>b['ready'] for a,b in zip(base,g)), 'delta',round(median(b['ready']-a['ready'] for a,b in zip(base,g)),1))
