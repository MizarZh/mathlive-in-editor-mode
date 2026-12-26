from statistics import median
import json,sys
g={}
for line in open(sys.argv[1]):
 x=json.loads(line);g[x['ix'],x['name'],x['stage']]=x
paired=[(x,g[i^1,n,s]) for (i,n,s),x in g.items() if i in (0,3)]
print('pairs',len(paired),'identical html',sum(x['html']==y['html'] for x,y in paired))
for stage in ['first','return']:
 for kind in ['mixed','dense','varied','']:
  pairs=[(x,y) for x,y in paired if x['stage']==stage and x['name'].startswith(kind)]
  print(stage,kind,len(pairs),*[f'{k}: {median(a[k] for a,b in pairs):.1f} -> {median(b[k] for a,b in pairs):.1f} ({sum(b[k]<a[k] for a,b in pairs)} wins)' for k in ['first','ready','peak']])
for k in ('memory','cpu'):print(k,min(x[k] for x in g.values()),max(x[k] for x in g.values()))
