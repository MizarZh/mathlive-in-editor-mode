import json,sys,collections,statistics
rows=[json.loads(l) for l in open(sys.argv[1])]
result=collections.defaultdict(list)
for r in rows:
 a=r['samples'];t=[0]+[v[0] for v in a]; a=[v for v in a if v[1] or v[2]]
 shift=lambda v,i:max([abs(x[i]-y[i]) for x,y in zip(v[3],a[-1][3]) if y[1]<760]+[0])
 row=dict(mode=r['mode'],ix=r['ix'],name=r['name'],stage=r['stage'],first=a[0][0],peak=max(y-x for x,y in zip(t,t[1:])),ready=next(v[0] for v in a if not v[2] and v[1]==a[-1][1]),pending=max(v[2] for v in a),final=a[-1][1],html=r['html'],**r['pressure'])
 for i,n in enumerate(['dx','dy','dw','dh']):row[n]=max(shift(v,i) for v in a)
 result[(r['name'][:-4],r['stage'],r['mode'])].append(row)
 print(json.dumps(row))
for k,g in sorted(result.items()):
 print(k,len(g),*[f'{n}={round(statistics.median(v[n] for v in g),1)}' for n in ['first','peak','ready','pending','memory']],*[f'{n}={round(max(v[n] for v in g),2)}' for n in ['dx','dy','dw','dh']],file=sys.stderr)
