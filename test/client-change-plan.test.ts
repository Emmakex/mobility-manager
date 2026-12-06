import test from "node:test";
import assert from "node:assert/strict";
import {previewClientChange,compareClientPreview,type ClientChangeInput} from "../src/crm/client-change-plan.ts";
const input:ClientChangeInput={snapshot:{clientId:"CLI-001",revision:"a".repeat(64),values:{"Nombre o empresa":"Empresa de prueba","Sector":"Comercio","Municipio":"Barcelona","Notas":""}},changes:{"Municipio":"Granollers","Notas":"Revisar ficha"}};
test("previews exact literal field diffs without executable capability",()=>{
 const r=previewClientChange(input);
 assert.deepEqual(r.diff,[{field:"Municipio",before:"Barcelona",after:"Granollers"},{field:"Notas",before:"",after:"Revisar ficha"}]);
 assert.equal(r.executable,false);assert.equal(r.requiresReview,true);assert.match(r.fingerprint,/^[a-f0-9]{64}$/);
 assert.equal(input.snapshot.values.Municipio,"Barcelona");
});
test("stable fingerprint independent of patch order",()=>{
 const a=previewClientChange(input),b=previewClientChange({...input,changes:{"Notas":"Revisar ficha","Municipio":"Granollers"}});
 assert.deepEqual(a,b);assert.equal(compareClientPreview(input,a.fingerprint).matches,true);
});
test("any change in revision, identity, baseline or proposed diff changes fingerprint",()=>{
 const a=previewClientChange(input);
 for(const x of [{...input,snapshot:{...input.snapshot,revision:"b".repeat(64)}},{...input,snapshot:{...input.snapshot,clientId:"CLI-002"}},{...input,snapshot:{...input.snapshot,values:{...input.snapshot.values,Sector:"Logística"}}},{...input,changes:{Municipio:"Mataró"}}]){
   assert.equal(compareClientPreview(x,a.fingerprint).matches,false);
 }
});
test("rejects unsupported fields and empty edits",()=>{
 const invalid={...input,changes:{Municipio:"Granollers","Estado":"Cliente"}};
 assert.throws(()=>previewClientChange(invalid),RangeError);
 assert.throws(()=>previewClientChange({...input,changes:{Municipio:"Barcelona"}}),RangeError);
 assert.throws(()=>previewClientChange({...input,changes:{}}),RangeError);
});
test("rejects formula-like text, control characters and missing required name",()=>{
 for(const v of ["=1+1","  +1","-1","@SUM(A1)","\uFEFF=1","line\nbreak","x".repeat(1001)]){
   assert.throws(()=>previewClientChange({...input,changes:{Notas:v}}),RangeError);
 }
 assert.throws(()=>previewClientChange({...input,changes:{"Nombre o empresa":" "}}),RangeError);
});
test("rejects invalid client identifiers, revisions and incomplete or invalid snapshots",()=>{
 assert.throws(()=>previewClientChange({...input,snapshot:{...input.snapshot,clientId:"=1"}}),RangeError);
 assert.throws(()=>previewClientChange({...input,snapshot:{...input.snapshot,revision:"old"}}),RangeError);
 assert.throws(()=>previewClientChange({...input,snapshot:{...input.snapshot,values:{...input.snapshot.values,Notas:"=1"}}}),RangeError);
 assert.throws(()=>compareClientPreview(input,"invalid"),RangeError);
});
