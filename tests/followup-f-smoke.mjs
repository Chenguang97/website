// Exercise the complete affected existing smoke scenarios; default smoke still
// runs all its original groups. This runner adds no production/test globals.
import fs from 'node:fs';
import path from 'node:path';
import Module from 'node:module';
const file=path.resolve('tests/smoke.js');let source=fs.readFileSync(file,'utf8');
const start=source.indexOf('async function main() {'),end=source.indexOf('\nmain().catch(',start);if(start<0||end<0)throw Error('Review smoke main boundary');
source=source.slice(0,start)+`async function main(){
 await testBlockedTimeDialogFlow();
 await testCoachScheduleFilters();
 await testCoachStudentPickerViewportPlacement();
 await testCoachPendingRequestFlow();
 for(const dom of testPages)dom.window.close();testPages.clear();
 console.log('Followup F affected smoke PASS: full retained exception validation/conflict/draft/save/reload plus real availability once-close path; picker/list/calendar/pending/viewport original protections.');
}
`+source.slice(end);const mod=new Module(file);mod.filename=file;mod.paths=Module._nodeModulePaths(path.dirname(file));mod._compile(source,file);
