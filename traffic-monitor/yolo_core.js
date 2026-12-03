/* YOLO26 detection math. Pixel data and inference stay in the browser. */
(function (root) {
  "use strict";
  const labels = ["person","bicycle","car","motorcycle","airplane","bus","train","truck","boat","traffic light","fire hydrant","stop sign","parking meter","bench","bird","cat","dog","horse","sheep","cow","elephant","bear","zebra","giraffe","backpack","umbrella","handbag","tie","suitcase","frisbee","skis","snowboard","sports ball","kite","baseball bat","baseball glove","skateboard","surfboard","tennis racket","bottle","wine glass","cup","fork","knife","spoon","bowl","banana","apple","sandwich","orange","broccoli","carrot","hot dog","pizza","donut","cake","chair","couch","potted plant","bed","dining table","toilet","tv","laptop","mouse","remote","keyboard","cell phone","microwave","oven","toaster","sink","refrigerator","book","clock","vase","scissors","teddy bear","hair drier","toothbrush"];
  const groups = {
    all: null, traffic: [0,1,2,3,5,6,7,8,9,11],
    sports: [0,29,30,31,32,33,34,35,36,37,38],
    animals: [14,15,16,17,18,19,20,21,22,23],
    everyday: [24,25,26,27,28,39,40,41,42,43,44,45,56,57,58,59,60,62,63,64,65,66,67,73,74]
  };
  function letterbox(width, height, size=640) {
    if (!(width>0 && height>0 && size>0)) throw new Error("Ungültige Bildgröße.");
    const ratio = Math.min(size/width, size/height);
    const w = Math.round(width*ratio), h = Math.round(height*ratio);
    return {w,h,left:Math.round((size-w)/2-.1),top:Math.round((size-h)/2-.1),sx:w/width,sy:h/height};
  }
  function decode(output, plan, width, height) {
    const dims=output.dims, data=output.data, result=[];
    if (dims.length!==3 || dims[0]!==1) throw new Error("Erwartet wird ein einzelnes YOLO26-Detektionsbild.");
    const endToEnd=dims[2]===6;
    const channelsFirst=dims[1]===84;
    if (!endToEnd && !channelsFirst && dims[2]!==84) throw new Error("Unbekanntes Ausgabeformat: "+dims.join(" × "));
    const count=endToEnd ? dims[1] : (channelsFirst ? dims[2] : dims[1]);
    const add=(x1,y1,x2,y2,score,cls) => {
      if (![x1,y1,x2,y2,score,cls].every(Number.isFinite) || score<.01 || !Number.isInteger(cls) || cls<0 || cls>=labels.length) return;
      x1=Math.max(0,Math.min(width,(x1-plan.left)/plan.sx));
      x2=Math.max(0,Math.min(width,(x2-plan.left)/plan.sx));
      y1=Math.max(0,Math.min(height,(y1-plan.top)/plan.sy));
      y2=Math.max(0,Math.min(height,(y2-plan.top)/plan.sy));
      if (x2>x1 && y2>y1) result.push({x1,y1,x2,y2,score,cls,label:labels[cls]});
    };
    if (endToEnd) {
      for(let i=0;i<count;i++) add(...data.subarray(i*6,i*6+6));
    } else {
      const at=(i,c)=>data[channelsFirst ? c*count+i : i*84+c];
      for(let i=0;i<count;i++) {
        let score=0,cls=0;
        for(let c=0;c<80;c++) if(at(i,c+4)>score){score=at(i,c+4);cls=c;}
        const x=at(i,0),y=at(i,1),w=at(i,2),h=at(i,3);
        add(x-w/2,y-h/2,x+w/2,y+h/2,score,cls);
      }
    }
    return {boxes:result,endToEnd};
  }
  function iou(a,b) {
    const overlap=Math.max(0,Math.min(a.x2,b.x2)-Math.max(a.x1,b.x1))*Math.max(0,Math.min(a.y2,b.y2)-Math.max(a.y1,b.y1));
    const union=(a.x2-a.x1)*(a.y2-a.y1)+(b.x2-b.x1)*(b.y2-b.y1)-overlap;
    return union>0 ? overlap/union : 0;
  }
  function select(decoded, threshold=.3, overlap=.45, group="all", maximum=100) {
    const allowed=groups[group] || null;
    const candidates=decoded.boxes.filter(b=>b.score>=threshold && (!allowed || allowed.includes(b.cls))).sort((a,b)=>b.score-a.score).slice(0,2000);
    const kept=[];
    for(const box of candidates) {
      if (decoded.endToEnd || !kept.some(b=>b.cls===box.cls && iou(b,box)>overlap)) kept.push(box);
      if (kept.length>=maximum) break;
    }
    return kept;
  }
  const api={labels,groups,letterbox,decode,iou,select};
  root.YoloCore=api;
  if(typeof module!=="undefined" && module.exports) module.exports=api;
})(globalThis);
