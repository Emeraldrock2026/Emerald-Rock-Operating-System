import { useEffect, useRef, useState } from "react";
/** Renders the actual generated PDF bytes, rather than relying on the browser's optional PDF plug-in. */
export function PdfPreview({bytes}:{bytes:Uint8Array}){
 const root=useRef<HTMLDivElement>(null);const [error,setError]=useState("");const [ready,setReady]=useState(false);
 useEffect(()=>{let stopped=false;let destroy:(()=>void)|undefined;setReady(false);setError("");
  void(async()=>{try{
   const pdfjs=await import("pdfjs-dist");pdfjs.GlobalWorkerOptions.workerSrc=new URL("pdfjs-dist/build/pdf.worker.min.mjs",import.meta.url).href;
   const task=pdfjs.getDocument({data:bytes.slice()});destroy=()=>void task.destroy();const pdf=await task.promise;
   if(stopped||!root.current)return;const canvases:HTMLCanvasElement[]=[];
   for(let i=1;i<=pdf.numPages;i++){if(stopped)return;const page=await pdf.getPage(i);const viewport=page.getViewport({scale:1.4});const canvas=document.createElement("canvas");canvas.width=viewport.width;canvas.height=viewport.height;canvas.style.width="100%";canvas.style.height="auto";canvas.style.display="block";canvas.style.background="white";canvas.style.marginBottom="20px";canvas.setAttribute("aria-label",`PDF Page ${i}`);canvases.push(canvas);const ctx=canvas.getContext("2d");if(ctx)await page.render({canvas,canvasContext:ctx,viewport}).promise;}
   if(!stopped&&root.current){root.current.replaceChildren(...canvases);setReady(true);}
  }catch(e){if(!stopped)setError(e instanceof Error?e.message:"The PDF preview could not be drawn.");}})();
  return()=>{stopped=true;destroy?.();};
 },[bytes]);
 return <div className="min-h-0 overflow-auto rounded-lg border border-border bg-muted p-3" style={{maxHeight:"68dvh"}} aria-label="Rendered Programme PDF" role="region"><p className="sr-only" role="status">{ready?"PDF Preview Ready":"Drawing PDF Preview…"}</p>{error?<p role="alert" className="text-destructive">{error}</p>:null}<div ref={root}/></div>;
}
