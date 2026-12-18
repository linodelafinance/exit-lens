/* Rebuild the boundary reports offline and compare to published files. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
require('../src/core.js');require('../src/receipt.js');
const archive=require('../evidence/horizon.json');
for(const [kind,bp] of [['pass',1902],['fail',1903]]){
  const value=globalThis.ExitReceipt.statement(archive,bp);
  const p=path.join(__dirname,'..','public','EL-'+kind+'.txt');
  if (process.argv[2]==='--init')fs.writeFileSync(p,value,{flag:'wx'});
  if(!fs.readFileSync(p).equals(Buffer.from(value)))throw Error('Report differs: '+kind);
  console.log(kind,crypto.createHash('sha256').update(value).digest('hex'));
}
