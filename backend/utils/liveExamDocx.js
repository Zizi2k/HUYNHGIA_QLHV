const JSZip = require('jszip');
const { XMLParser } = require('fast-xml-parser');
const { generateQuizSampleDocx } = require('./quizDocxParser');
const DOCX_IMAGE_LIMIT = 500;
const DOCX_UPLOAD_MB = 30;
const DOCX_UPLOAD_BYTES = DOCX_UPLOAD_MB * 1024 * 1024;
const parser = new XMLParser({ preserveOrder:true, ignoreAttributes:false, trimValues:false, parseTagValue:false });
const key = node => Object.keys(node || {}).find(k=>k!==':@');
const name = node => key(node)?.split(':').pop();
const children = node => node?.[key(node)] || [];
const get = (node,n) => children(node).find(x=>name(x)===n);
const attr = (node,n) => node?.[':@']?.['@_m:'+n] ?? node?.[':@']?.['@_w:'+n];
const rawText = node => children(node).map(x=>x['#text'] ?? rawText(x)).join('');
const escape = s => s.replace(/[\\{}$%#&_~^]/g,c=>c==='\\'?'\\backslash ':c==='^'?'\\hat{}':c==='~'?'\\sim ':'\\'+c);
const groups = new Set(['oMath','oMathPara','num','den','e','sub','sup','deg','r','lim','fName']);
function latex(node) {
  const type=name(node), part=n=>{const child=get(node,n);if(!child)throw Error('Thiếu thành phần công thức Word.');return latex(child);};
  if(type==='t')return escape(rawText(node));
  if(groups.has(type))return children(node).filter(x=>!name(x)?.endsWith('Pr')).map(latex).join(' ');
  switch(type){
    case 'f': return `\\frac{${part('num')}}{${part('den')}}`;
    case 'rad': {const degree=get(node,'deg');const d=degree?latex(degree).trim():'';return `\\sqrt${d?'['+d+']':''}{${part('e')}}`;}
    case 'sSup':return `{${part('e')}}^{${part('sup')}}`;
    case 'sSub':return `{${part('e')}}_{${part('sub')}}`;
    case 'sSubSup':return `{${part('e')}}_{${part('sub')}}^{${part('sup')}}`;
    case 'bar': return (attr(get(get(node,'barPr'),'pos'),'val')==='bot'?'\\underline':'\\overline')+'{'+part('e')+'}';
    case 'acc': {
      const mark=attr(get(get(node,'accPr'),'chr'),'val')||'̂';
      const command=({'̂':'hat','̃':'tilde','̄':'bar','⃗':'vec','̇':'dot','̈':'ddot'})[mark];
      if(!command)throw Error('Dấu toán học Word chưa hỗ trợ.');
      return '\\'+command+'{'+part('e')+'}';
    }
    case 'm': return '\\begin{matrix}'+children(node).filter(n=>name(n)==='mr')
      .map(row=>children(row).filter(n=>name(n)==='e').map(latex).join(' & ')).join(' \\\\ ')+'\\end{matrix}';
    case 'eqArr': return '\\begin{gathered}'+children(node).filter(n=>name(n)==='e').map(latex).join(' \\\\ ')+'\\end{gathered}';
    case 'limLow':return `\\mathop{${part('e')}}_{${part('lim')}}`;
    case 'limUpp':return `\\mathop{${part('e')}}^{${part('lim')}}`;
    case 'func':return `\\operatorname{${part('fName')}}{${part('e')}}`;
    case 'd': {const pr=get(node,'dPr'),left=attr(get(pr,'begChr'),'val')??'(',right=attr(get(pr,'endChr'),'val')??')';
      const delim=c=>c===''?'.':c==='{'?'\\{':c==='}'?'\\}':c;
      return `\\left${delim(left)} ${children(node).filter(n=>name(n)==='e').map(latex).join(' , ')} \\right${delim(right)}`;}
    case 'nary': {const pr=get(node,'naryPr'),operator=({'∑':'\\sum','∏':'\\prod','∫':'\\int','∬':'\\iint','∮':'\\oint'})[attr(get(pr,'chr'),'val')||'∫'];
      if(!operator)throw Error('Toán tử Word chưa hỗ trợ.');return operator+`_{${get(node,'sub')?part('sub'):''}}^{${get(node,'sup')?part('sup'):''}}{${part('e')}}`;}
    default: throw Error('Công thức Word chưa hỗ trợ: '+type+'. Hãy chuyển sang Equation hoặc LaTeX trước khi nhập.');
  }
}
function line(paragraph,registerImage){
  let highlighted=false;
  function walk(node){
    const tag=key(node),type=name(node);
    if(tag==='m:oMath'||tag==='m:oMathPara')return '$'+latex(node)+'$';
    if(tag==='w:t')return rawText(node);
    if(tag==='w:tab'||tag==='w:br')return ' ';
    if(type==='drawing'){
      if(!registerImage)throw Error('Ảnh trong Word cần được nhập qua hệ thống.');
      const ids=[];
      function findBlips(n){if(name(n)==='blip'){const id=n?.[':@']?.['@_r:embed'];if(!id)throw Error('Chỉ hỗ trợ ảnh được nhúng trực tiếp trong Word.');ids.push(id);}if(Array.isArray(children(n)))for(const c of children(n))findBlips(c);}
      findBlips(node);
      if(!ids.length)throw Error('Đối tượng hình ảnh Word không hỗ trợ.');
      return ids.map(registerImage).join(' ');
    }
    if(['object','pict'].includes(type))throw Error('File chứa đối tượng Word không hỗ trợ. Hãy chuyển thành ảnh PNG/JPG hoặc Word Equation.');

    if(tag==='w:highlight'&&['yellow','lightyellow','darkyellow'].includes(String(attr(node,'val')).toLowerCase()))highlighted=true;
    if(!Array.isArray(children(node)))return '';
    return children(node).map(walk).join('');
  }
  return {text:walk(paragraph).trim(),highlighted};
}
async function parseLiveDocx(buffer,{storeImages}={}){
  const zip=await JSZip.loadAsync(buffer),file=zip.file('word/document.xml');
  if(!file||file._data?.uncompressedSize>5*1024*1024)throw Error('Nội dung DOCX không hợp lệ hoặc quá lớn.');
  const xml=await file.async('string');
  if(xml.length>5*1024*1024||/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('Nội dung Word không hợp lệ.');
  const document=parser.parse(xml).find(n=>name(n)==='document'),body=get(document,'body');
  if(!body)throw Error('Thiếu nội dung DOCX.');
  const result=[];let current=null;
  const refs=[];
  const registerImage=storeImages?(id)=>{if(refs.length>=DOCX_IMAGE_LIMIT)throw Error(`Tối đa ${DOCX_IMAGE_LIMIT} ảnh nhúng trong một file Word.`);refs.push(id);return '[[HG_IMAGE_'+(refs.length-1)+']]';}:null;

  function finish(){
    if(!current)return;
    if(!current.prompt.trim())throw Error('Câu '+current.number+' thiếu nội dung.');
    if(current.kind==='choice' && (current.options.length!==4||current.options.some(x=>!x)))throw Error('Câu '+current.number+' cần đủ A, B, C, D.');
    if(current.marked.length>1)throw Error('Câu '+current.number+' có nhiều đáp án tô vàng.');
    result.push({kind:current.kind,prompt:current.prompt,options:current.options,correct:current.marked[0]??null,maxPoints:1,seconds:60});
  }
  for(const p of children(body)){
    if(name(p)==='tbl')throw Error('Vui lòng đưa câu hỏi ra ngoài bảng Word.');
    if(name(p)!=='p')continue;
    const {text,highlighted}=line(p,registerImage);
    if(!text)continue;
    const q=text.match(/^Câu\s+(\d+)\s*[:.)]\s*(.*)$/iu);
    if(q){finish();const essay=/^\[Tự luận\]\s*/iu.test(q[2]);current={number:q[1],kind:essay?'essay':'choice',prompt:q[2].replace(/^\[Tự luận\]\s*/iu,''),options:[],marked:[]};continue;}
    if(!current)continue;
    const option=text.match(/^([A-D])[.):]\s*(.*)$/u);
    if(option&&current.kind==='choice'){
      const i=option[1].charCodeAt(0)-65;
      if(i!==current.options.length)throw Error('Câu '+current.number+' cần đáp án A, B, C, D theo thứ tự.');
      current.options.push(option[2]);if(highlighted)current.marked.push(i);
    }else if(!current.options.length)current.prompt+='\n'+text;
    else current.options[current.options.length-1]+='\n'+text;
  }
  finish();
  if(!result.length||result.length>100)throw Error('File cần từ 1 đến 100 câu theo mẫu.');
  if(refs.length){
    // Resolve only internal image relationships. Never fetch an external URL.
    const relFile=zip.file('word/_rels/document.xml.rels');
    if(!relFile||relFile._data?.uncompressedSize>1024*1024)throw Error('Thiếu danh sách ảnh Word hoặc quá lớn.');
    const relXml=await relFile.async('string');
    if(relXml.length>1024*1024||/<!DOCTYPE|<!ENTITY/i.test(relXml))throw Error('Danh sách ảnh Word không hợp lệ.');
    const relationships=parser.parse(relXml).find(n=>name(n)==='Relationships');
    const map=new Map(children(relationships).filter(n=>name(n)==='Relationship').map(n=>[n[':@']?.['@_Id'],n[':@']]));
    const buffers=[];
    const indices = new Map();
    let totalBytes = 0;
    for(const id of new Set(refs)){
      const rel=map.get(id),target=rel?.['@_Target'];
      if(!rel?.['@_Type']?.endsWith('/image')||rel['@_TargetMode']==='External'||typeof target!=='string'||!/^media\/[a-zA-Z0-9_.-]+$/.test(target))throw Error('Ảnh Word phải được nhúng trực tiếp trong tài liệu.');
      const image=zip.file('word/'+target);
      if(!image||image._data?.uncompressedSize>1024*1024)throw Error('Mỗi ảnh Word tối đa 1 MB.');
      if (totalBytes + image._data?.uncompressedSize > DOCX_UPLOAD_BYTES) {
        throw Error(`Tổng dung lượng ảnh nhúng tối đa ${DOCX_UPLOAD_MB} MB.`);
      }
      const bytes=await image.async('nodebuffer');
      if(bytes.length>1024*1024)throw Error('Mỗi ảnh Word tối đa 1 MB.');
      totalBytes += bytes.length;
      if (totalBytes > DOCX_UPLOAD_BYTES) throw Error(`Tổng dung lượng ảnh nhúng tối đa ${DOCX_UPLOAD_MB} MB.`);
      indices.set(id, buffers.length);
      buffers.push(bytes);
    }
    // Keep multiple embedded image references in the same order as the document.
    const ids=await storeImages(buffers);
    const replace=text=>text.replace(/\[\[HG_IMAGE_(\d+)\]\]/g,(_,i)=>'\n\n```hg-image\n'+ids[indices.get(refs[Number(i)])]+'\n```\n\n');
    for(const q of result){q.prompt=replace(q.prompt);q.options=q.options.map(replace);}
  }
  return result;
}
async function sampleLiveDocx(){
  const zip=await JSZip.loadAsync(await generateQuizSampleDocx());
  let xml=await zip.file('word/document.xml').async('string');
  xml=xml.replace('<w:document ','<w:document xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" ');
  const sample='<w:p><w:r><w:t xml:space="preserve">Câu 4: [Tự luận] Tính </w:t></w:r><m:oMath><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath></w:p>';
  xml=xml.replace('<w:sectPr>',sample+'<w:sectPr>');
  zip.file('word/document.xml',xml);
  return zip.generateAsync({type:'nodebuffer'});
}
module.exports={parseLiveDocx,sampleLiveDocx,DOCX_IMAGE_LIMIT,DOCX_UPLOAD_MB,DOCX_UPLOAD_BYTES};
