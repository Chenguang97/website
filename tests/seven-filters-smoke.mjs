// Run existing complete relevant smoke functions, without changing their asserts
// or the default full smoke entry. Parent still runs the full composed suite.
import fs from 'node:fs';
import path from 'node:path';
import Module from 'node:module';
const file=path.resolve('tests/smoke.js');
let source=fs.readFileSync(file,'utf8');
const start=source.indexOf('async function main() {'),end=source.indexOf('\nmain().catch(',start);
if(start<0||end<0)throw Error('Smoke function boundary changed');
source=source.slice(0,start)+`async function main(){
 await testCoachScheduleFilters();
 await testCoachStudentPickerViewportPlacement();
 await testCoachPendingRequestFlow();
 await testFullStudentPage();
 for(const dom of testPages)dom.window.close();testPages.clear();
 console.log('Seven filters existing smoke PASS: complete coach picker/list/calendar, viewport/current/history scopes, pending requests and full student functions.');
}
`+source.slice(end);
const mod=new Module(file);mod.filename=file;mod.paths=Module._nodeModulePaths(path.dirname(file));mod._compile(source,file);
