const solc=require('solc'),fs=require('fs'),path=require('path');
const dir='contracts',src={};
const walk=(d,p='')=>fs.readdirSync(d,{withFileTypes:true}).forEach(f=>f.isDirectory()?walk(d+'/'+f.name,p+f.name+'/'):f.name.endsWith('.sol')&&(src[p+f.name]={content:fs.readFileSync(d+'/'+f.name,'utf8')}));
walk(dir);
src['Mocks.sol']={content:fs.readFileSync(__dirname+'/Mocks.sol','utf8')};
const imp=p=>{try{return{contents:fs.readFileSync('node_modules/'+p.replace('contracts@5.4.0','contracts'),'utf8')}}catch(e){return{error:'nf '+p}}};
const out=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:src,settings:{optimizer:{enabled:true,runs:200},evmVersion:'cancun',outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}}}),{import:imp}));
let bad=0;for(const e of out.errors||[]){if(e.severity=='error'){bad=1}console.log(e.formattedMessage)}
if(bad)process.exit(1);
const art={};for(const f in src)for(const c in out.contracts[f]||{}){const k=out.contracts[f][c];if(k.evm.bytecode.object)art[c]={file:f,abi:k.abi,bytecode:'0x'+k.evm.bytecode.object,size:k.evm.deployedBytecode.object.length/2}}
fs.writeFileSync(__dirname+'/artifacts.json',JSON.stringify(art));
if(process.argv.includes('--abi')){fs.mkdirSync('abi',{recursive:true});for(const c in art)if(art[c].file!=='Mocks.sol')fs.writeFileSync('abi/'+c+'.json',JSON.stringify(art[c].abi,null,1)+'\n')}
for(const c in art)console.log(c.padEnd(18),art[c].size,art[c].size>24576?'TOO BIG':'');
