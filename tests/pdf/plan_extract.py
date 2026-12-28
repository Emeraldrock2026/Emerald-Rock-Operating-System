"""Extract actual generated PDF text positions and table swatches for regression tests."""
import io,json,sys
from pypdf import PdfReader
pages=[]
for page in PdfReader(io.BytesIO(sys.stdin.buffer.read())).pages:
    items=[]; rects=[]; colour=None; path=[]
    def text(t,cm,tm,font,size):
        if t.strip():items.append({'text':t.strip(),'x':tm[4],'y':tm[5],'size':size})
    def operand(op,args,cm,tm):
        global colour,path
        if op==b'rg':colour=[float(v) for v in args]
        if op==b'm':path=[]
        if op in (b'm',b'l',b'c'):
            px,py=float(args[-2]),float(args[-1]);path.append((float(cm[0])*px+float(cm[2])*py+float(cm[4]),float(cm[1])*px+float(cm[3])*py+float(cm[5])))
        if op==b'f' and len(path)>=4:
            xs,ys=zip(*path);rects.append({'x':min(xs),'y':min(ys),'w':max(xs)-min(xs),'h':max(ys)-min(ys),'colour':colour})
        if op==b're':rects.append({'x':float(args[0])+float(cm[4]),'y':float(args[1])+float(cm[5]),'w':float(args[2]),'h':float(args[3]),'colour':colour})
    page.extract_text(visitor_text=text,visitor_operand_before=operand)
    pages.append({'width':float(page.mediabox.width),'height':float(page.mediabox.height),'items':items,'rects':rects})
print(json.dumps(pages))
