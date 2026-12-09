import concurrent.futures, subprocess, time, statistics, os, json
def run(i):
    worker=9001+i
    sql=f"select public.she_v24_education_history_page_v1('00000000-0000-0000-0000-000000000001','worker:{worker}','eduCommon',null,null,50)"
    t=time.perf_counter()
    p=subprocess.run(['psql','-X','-At','-h','127.0.0.1','-U','postgres','-d','historyqa','-v','ON_ERROR_STOP=1','-c',sql],capture_output=True,text=True,check=True)
    result=json.loads(p.stdout.strip())
    assert result['code']==200 and len(result['rows'])==50,(i,result)
    return (time.perf_counter()-t)*1000
with concurrent.futures.ThreadPoolExecutor(max_workers=25) as ex:
    times=list(ex.map(run,range(25)))
print("PASS 25 concurrent indexed history pages; client elapsed ms",json.dumps({'min':round(min(times),2),'median':round(statistics.median(times),2),'max':round(max(times),2)}))
