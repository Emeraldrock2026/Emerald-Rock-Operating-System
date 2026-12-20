import json
def enc(v):
    n=[0]
    def e(x):
        if x is None: return {"t":2,"s":0}
        if x is True: return {"t":2,"s":2}
        if x is False: return {"t":2,"s":3}
        if isinstance(x,(int,float)): return {"t":0,"s":x}
        if isinstance(x,str): return {"t":1,"s":x.replace("\\","\\\\").replace("\n","\\n")}
        i=n[0]; n[0]+=1
        if isinstance(x,list): return {"t":9,"i":i,"l":len(x),"a":[e(y) for y in x],"o":0}
        return {"t":10,"i":i,"p":{"k":list(x.keys()),"v":[e(y) for y in x.values()]},"o":0}
    return e(v)
def dec(n):
    t=n["t"]
    if t==0: return n["s"]
    if t==1: return n["s"].replace("\\n","\n").replace("\\\\","\\")
    if t==2: return {0:None,1:None,2:True,3:False}.get(n["s"])
    if t==9: return [dec(x) for x in n["a"]]
    if t==10: return {k:dec(v) for k,v in zip(n["p"]["k"],n["p"]["v"])}
    return None
def reply(result):
    root={"t":10,"i":0,"p":{"k":["result","error","context"],"v":[None,{"t":2,"s":1},None]},"o":0}
    body=enc({"result":result,"context":{}})
    # renumber: keep it simple by encoding the whole envelope and patching error to undefined
    env=enc({"result":result,"error":None,"context":{}}); env["p"]["v"][1]={"t":2,"s":1}
    return json.dumps(env)
