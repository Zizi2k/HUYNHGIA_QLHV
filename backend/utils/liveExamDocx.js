const JSZip = require('jszip');
const { XMLParser } = require('fast-xml-parser');
const { generateQuizSampleDocx } = require('./quizDocxParser');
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
function line(paragraph){
  let highlighted=false;
  function walk(node){
    const tag=key(node),type=name(node);
    if(tag==='m:oMath'||tag==='m:oMathPara')return '$'+latex(node)+'$';
    if(tag==='w:t')return rawText(node);
    if(tag==='w:tab'||tag==='w:br')return ' ';
    if(['drawing','object','pict'].includes(type))throw Error('File chứa hình ảnh hoặc công thức dạng đối tượng. Hãy dùng Word Equation có thể chỉnh sửa.');
    if(tag==='w:highlight'&&['yellow','lightyellow','darkyellow'].includes(String(attr(node,'val')).toLowerCase()))highlighted=true;
    if(!Array.isArray(children(node)))return '';
    return children(node).map(walk).join('');
  }
  return {text:walk(paragraph).trim(),highlighted};
}
async function parseLiveDocx(buffer){
  const zip=await JSZip.loadAsync(buffer),file=zip.file('word/document.xml');
  if(!file||file._data?.uncompressedSize>5*1024*1024)throw Error('Nội dung DOCX không hợp lệ hoặc quá lớn.');
  const xml=await file.async('string');
  if(xml.length>5*1024*1024||/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('Nội dung Word không hợp lệ.');
  const document=parser.parse(xml).find(n=>name(n)==='document'),body=get(document,'body');
  if(!body)throw Error('Thiếu nội dung DOCX.');
  const result=[];let current=null;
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
    const {text,highlighted}=line(p);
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
module.exports={parseLiveDocx,sampleLiveDocx};
