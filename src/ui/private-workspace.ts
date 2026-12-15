// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Presentation only: never import the synthetic demo data into private views.
import type {WebModule,WebRole,WebMembershipView} from "../auth/web-access.ts";
export const labels:Record<WebModule,string>={dashboard:"Dashboard",clients:"Clientes",opportunities:"Oportunidades",inventory:"Inventario",finance:"Finanzas",users:"Usuarios"};
const roles:Record<WebRole,string>={owner:"Propietario",admin:"Administrador",commercial:"Comercial",operator:"Operaciones",driver:"Conductor",accounting:"Contabilidad",reader:"Consulta"};
const groups:ReadonlyArray<{title:string;items:readonly WebModule[]}>= [
 {title:"Dirección",items:["dashboard","finance"]},
 {title:"Comercial",items:["clients","opportunities"]},
 {title:"Automoción",items:["inventory"]},
 {title:"Administración",items:["users"]}
];
const descriptions:Record<WebModule,string>={dashboard:"Actividad de nuestras líneas de transporte y automoción.",clients:"Directorio comercial de clientes.",opportunities:"Seguimiento y cartera comercial.",inventory:"Vehículos y precios objetivo.",finance:"Ingresos, costes y rentabilidad por línea.",users:"Control de acceso al espacio empresarial."};
export const escape=(s:unknown)=>String(s??"—").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
// CSS adapted from the reviewed public demo, with no asset requests or client-side scripts.
const css=String.raw`
:root{color-scheme:light;--ink:#14243b;--muted:#526278;--line:#dce4ec;--paper:#f5f7fa;--teal:#075b66;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:16px}
*{box-sizing:border-box}body{margin:0;color:var(--ink);background:var(--paper);line-height:1.55}a{color:#075b66;text-underline-offset:.2em}a:focus-visible,[tabindex]:focus-visible{outline:3px solid #b45309;outline-offset:3px}.skip{position:absolute;left:1rem;top:-8rem;padding:.75rem;background:white;z-index:5}.skip:focus{top:1rem}.layout{display:grid;grid-template-columns:16.5rem minmax(0,1fr);min-height:100vh}.sidebar{background:#14243b;color:white;padding:1.5rem 1rem}.brand{display:flex;align-items:center;gap:.8rem;color:white;text-decoration:none;font-size:.8rem;padding:.4rem .3rem 1.4rem}.brand strong{display:block;font-size:1.05rem}.monogram{background:#075b66;border:1px solid #70b1ba;border-radius:.7rem;display:grid;place-items:center;width:2.6rem;height:2.6rem;font-weight:800;font-size:1.25rem}.nav-group{margin:1rem 0}.nav-group p,.side-note{margin:.5rem .7rem;font-size:.77rem;letter-spacing:.04em;color:#c2d0e0}.nav-group a{display:flex;align-items:center;min-height:44px;gap:.7rem;padding:.55rem .7rem;color:#f2f6fc;text-decoration:none;border:1px solid transparent;border-radius:.5rem}.nav-group a span{font-size:.73rem;color:#b9ccdf}.nav-group a:hover{background:#263b55}.nav-group a[aria-current=page]{background:#345685;border-color:#94afce;font-weight:700}.sidebar a:focus-visible{outline-color:#facc15}main{min-width:0;padding:clamp(1rem,3vw,2.7rem);max-width:100rem;width:100%;margin:auto;align-self:start}.top{display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap}.eyebrow{font-size:.75rem;font-weight:700;letter-spacing:.12em;color:var(--muted);margin:0}h1{font-size:clamp(1.7rem,3vw,2.5rem);line-height:1.2;margin:.3rem 0}.mode{font-size:.85rem;font-weight:700;padding:.4rem .8rem;border:1px solid #98a7b9;background:white;border-radius:999px}.source{font-size:.85rem;color:#35465c;border-left:3px solid #345685;background:#e8eef5;padding:.65rem .9rem;margin:1.2rem 0}.intro{font-size:1.05rem;color:var(--muted)}h2{font-size:1.2rem;margin:1.8rem 0 .8rem}h3{font-size:1rem;margin:0}.metrics,.business{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr))}.metric,.line,.notice,.table-wrap{background:white;border:1px solid var(--line);border-radius:.85rem;padding:1.2rem;box-shadow:0 2px 6px #14243b08}.metric .metric-label{color:var(--muted);font-size:.88rem;font-weight:650}.metric strong{display:block;font-size:clamp(1.4rem,2.2vw,2rem);font-variant-numeric:tabular-nums;margin:.45rem 0;overflow-wrap:anywhere}.metric p{font-size:.82rem;margin:0;color:var(--muted)}.business{grid-template-columns:repeat(2,minmax(0,1fr))}.line{border-top:4px solid var(--teal)}.line-1{border-top-color:#754526}.line dl{margin:1rem 0}.line dl div{display:flex;justify-content:space-between;gap:.5rem;padding:.4rem 0;border-bottom:1px solid var(--line)}.line dt{color:var(--muted)}.line dd{font-weight:650;margin:0;text-align:right}.line a,.notice a{display:inline-block;padding:.45rem 0;min-height:44px;font-weight:650}.notice{margin-top:1.5rem}.notice h2{margin:0}.notice p{color:var(--muted)}.table-wrap{overflow:auto;margin-top:1.5rem}table{width:100%;border-collapse:collapse;min-width:35rem;text-align:left}caption{text-align:left;font-weight:700;font-size:1.1rem;padding:0 0 .75rem}th,td{padding:.75rem;border-bottom:1px solid var(--line);vertical-align:top}thead{background:#edf2f7}tbody th{font-weight:600}footer{margin-top:2rem;color:var(--muted);font-size:.82rem}@media(max-width:820px){.layout{grid-template-columns:minmax(0,1fr)}.sidebar{padding:1rem}.brand{padding-bottom:.5rem}nav{display:flex;flex-wrap:wrap;gap:.4rem 1rem}.nav-group{margin:0;flex:1 1 9rem}.side-note{margin-top:1rem}.business{grid-template-columns:1fr}}.section-heading{display:flex;align-items:baseline;justify-content:space-between;gap:.75rem;flex-wrap:wrap}.tag{font-size:.78rem;color:#35465c;border:1px solid #b5c3d1;border-radius:999px;padding:.25rem .65rem;background:white}.muted{color:var(--muted);font-size:.9rem}.hero-value{font-size:clamp(1.7rem,3vw,2.4rem);font-weight:750;margin:.65rem 0 0;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.liquidity{border-top-color:#4c466f}.line summary{cursor:pointer;min-height:44px;padding:.3rem 0;overflow-wrap:anywhere}.line summary .muted{display:block;margin-left:1rem}.line summary:focus-visible{outline:3px solid #b45309;outline-offset:3px}.linked-list{padding-left:1.3rem}.linked-list li{margin:.5rem 0;overflow-wrap:anywhere}.record-list article{margin-top:.75rem}.record-list article:target,details:target{outline:3px solid #075b66;outline-offset:3px}.notice summary{cursor:pointer;min-height:44px;padding:.3rem 0}.notice summary:focus-visible{outline:3px solid #b45309;outline-offset:3px}.calc-fields,.calc-results{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:1rem}.calc-fields label{display:flex;flex-direction:column;gap:.35rem;font-weight:600;font-size:.88rem}.calc-fields input,.calc-fields select{min-width:0;width:100%;min-height:44px;font:inherit;color:var(--ink);border:1px solid #8797aa;border-radius:.5rem;padding:.5rem .65rem;background:white}.calc-fields input:focus-visible,button:focus-visible{outline:3px solid #b45309;outline-offset:3px}fieldset{min-width:0;border:1px solid var(--line);border-radius:.5rem;padding:1rem;margin:1rem 0}legend{font-weight:650}#calculator-run{background:#075b66;color:white;border:1px solid #075b66;border-radius:.5rem;min-height:44px;padding:.65rem 1rem;font:inherit;font-weight:700;cursor:pointer}#calculator-run:disabled{background:#526278;cursor:default}.calc-results div{padding:.75rem;border:1px solid var(--line);border-radius:.5rem}.calc-results dt{font-size:.85rem;color:var(--muted)}.calc-results dd{margin:.25rem 0 0;font-weight:700;overflow-wrap:anywhere}[hidden]{display:none!important}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}}
/* 09J.1: shared presentation only. No new assets, network or executable controls. */
:root{--surface:#fff;--accent:#14243b;--space:clamp(.85rem,1.5vw,1.25rem);--line:#d5dfe9;--paper:#f2f5f9}
body[data-area="commercial"]{--accent:#345685}
body[data-area="operations"]{--accent:#075b66}
body[data-area="automotive"]{--accent:#754526}
body[data-area="control"]{--accent:#4c466f}
body{overflow-wrap:break-word}
.top{align-items:flex-start;border-bottom:1px solid var(--line);padding-bottom:1.15rem}
.top>div{min-width:0;flex:1 1 19rem}
.eyebrow{color:var(--accent)}
.page-description{color:var(--muted);font-size:.94rem;margin:.5rem 0 0;max-width:65ch}
.mode{flex:0 1 auto;color:var(--ink);border-color:#8797aa}
.source{border-left-color:var(--accent);border-radius:.3rem}
.intro{max-width:85ch}
main>section+section{margin-top:2rem}
main>section>h2{border-bottom:1px solid var(--line);padding-bottom:.55rem}
.metrics,.business{gap:var(--space);margin-block:1rem}
.metric,.line,.notice,.table-wrap{min-width:0;padding:var(--space);box-shadow:0 2px 8px #14243b0c}
.metric{border-top:3px solid var(--accent)}
.metric .metric-label{font-size:.9rem;line-height:1.4}
.metric p{font-size:.86rem}
.line dl div{flex-wrap:wrap}
.line dd{min-width:0;overflow-wrap:anywhere}
.table-wrap{max-width:100%;margin-block:1rem;scrollbar-color:#8797aa #edf2f7;scrollbar-width:auto}
table{font-variant-numeric:tabular-nums}
#membership-title+.table-wrap th:nth-child(2),#membership-title+.table-wrap td:nth-child(2){white-space:nowrap;overflow-wrap:normal}
th,td{overflow-wrap:anywhere}
tbody tr:nth-child(even){background:#f7f9fc}
tbody tr:last-child>*{border-bottom:0}
caption{font-size:1rem}
main a:focus-visible,main [tabindex]:focus-visible,main summary:focus-visible,main button:focus-visible,main input:focus-visible{outline:3px solid #92520b;outline-offset:3px}
.sidebar a:focus-visible{outline:3px solid #facc15;outline-offset:3px}
.skip{z-index:10}
footer{padding-top:1rem;border-top:1px solid var(--line)}
@media(min-width:821px){
 .sidebar{position:sticky;top:0;align-self:start;min-height:100vh;max-height:100vh;overflow-y:auto}
 main{padding-block:clamp(1.5rem,3vw,2.7rem)}
}
@media(max-width:820px){
 .sidebar nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9.5rem),1fr));gap:.5rem}
 .nav-group{min-width:0}
 .nav-group a{gap:.4rem;padding:.45rem}
 .nav-group a span{flex:none}
 .brand strong{overflow-wrap:anywhere}
 .table-wrap{padding:.75rem}
 table{min-width:32rem}
 th,td{padding:.65rem}
}
@media(max-width:420px){
 main{padding:.85rem}
 .sidebar{padding:.75rem}
 .sidebar nav{grid-template-columns:repeat(2,minmax(0,1fr))}
 .nav-group a{font-size:.85rem}
 .nav-group a span{display:none}
 .nav-group p,.side-note{margin-inline:.25rem}
 .mode{font-size:.8rem}
 .metrics{grid-template-columns:minmax(0,1fr)}
 .line dl div{display:block}
 .line dd{text-align:left}
}
@media(forced-colors:active){
 .metric,.line,.notice,.table-wrap,.mode,.source{border:1px solid CanvasText}
 .nav-group a[aria-current=page]{border:2px solid Highlight}
 :focus-visible{outline:3px solid Highlight!important}
}

.logout{margin:1rem .7rem;width:calc(100% - 1.4rem);min-height:44px;background:transparent;color:#fff;border:1px solid #94afce;border-radius:.5rem;font:inherit;cursor:pointer}
.logout:hover{background:#263b55}.logout:focus-visible{outline:3px solid #facc15;outline-offset:3px}
.auth-shell{min-height:100vh;display:grid;place-items:center;padding:1.2rem;background:linear-gradient(135deg,#14243b,#075b66)}
.auth-card{width:min(100%,32rem);background:white;padding:clamp(1.5rem,5vw,3rem);border-radius:1rem;box-shadow:0 12px 40px #0003}
.auth-card .brand{color:#14243b}.auth-card .monogram{color:white}
.primary{display:inline-flex;justify-content:center;align-items:center;min-height:44px;padding:.7rem 1rem;background:#075b66;color:white;border:1px solid #075b66;border-radius:.5rem;font-weight:700;text-decoration:none}
.auth-card .primary{width:100%;margin:1rem 0}.empty{padding:1.4rem;background:white;border:1px dashed var(--line);border-radius:.7rem;color:var(--muted)}
.table-wrap table{min-width:32rem}.table-wrap td,.table-wrap th{overflow-wrap:anywhere}
.auth-card .brand strong{font-size:1.05rem}
`;
const brand='<span class="monogram" aria-hidden="true">M</span><span>Kairoseth<strong>Mobility Manager</strong></span>';
type Navigation={modules:readonly WebModule[];role:WebRole;current?:WebModule;reviewEnabled?:boolean};
export function page(title:string,body:string,nav?:Navigation){
 const head='<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>'+escape(title)+' · Mobility Manager</title><style>'+css+'</style></head>';
 if(!nav)return head+'<body><main class="auth-shell"><section class="auth-card" aria-labelledby="page-title"><div class="brand">'+brand+'</div><p class="eyebrow">ESPACIO EMPRESARIAL PRIVADO</p><h1 id="page-title">'+escape(title)+'</h1>'+body+'<footer>Acceso restringido · Kairoseth Mobility Manager</footer></section></main></body></html>';
 const navigation=groups.map(g=>{const items=g.items.filter(m=>nav.modules.includes(m));return items.length?'<div class="nav-group"><p>'+escape(g.title)+'</p>'+items.map(m=>'<a href="/app/'+m+'"'+(nav.current===m?' aria-current="page"':'')+'>'+escape(labels[m])+'</a>').join("")+'</div>':"";}).join("");
 return head+'<body><a class="skip" href="#main">Saltar al contenido</a><div class="layout"><aside class="sidebar"><a class="brand" href="/app">'+brand+'</a><nav aria-label="Navegación principal">'+navigation+'</nav><p class="side-note">'+escape(roles[nav.role])+' · Espacio privado</p><form method="post" action="/app/logout"><button class="logout">Cerrar sesión</button></form></aside><main id="main" tabindex="-1"><header class="top"><div><p class="eyebrow">ÁREA DE TRABAJO · GESTIÓN EMPRESARIAL</p><h1>'+escape(title)+'</h1>'+(nav.current?'<p class="page-description">'+escape(descriptions[nav.current])+'</p>':"")+'</div><span class="mode">'+(nav.reviewEnabled?"Operaciones supervisadas":"Solo lectura")+'</span></header>'+body+'<footer>Mobility Manager · Uso interno · '+escape(roles[nav.role])+'</footer></main></div></body></html>';
}
export function metric(label:string,value:unknown,detail:string){
 return '<article class="metric"><p class="metric-label">'+escape(label)+'</p><strong>'+escape(value)+'</strong><p>'+escape(detail)+'</p></article>';
}
export function table(headers:string[],rows:unknown[][],caption="Registros del CRM"){
 if(!rows.length)return '<p class="empty">No hay registros.</p>';
 return '<div class="table-wrap" role="region" aria-label="'+escape(caption)+'" tabindex="0"><table><caption>'+escape(caption)+'</caption><thead><tr>'+headers.map(h=>'<th scope="col">'+escape(h)+'</th>').join("")+'</tr></thead><tbody>'+rows.map(r=>"<tr>"+r.map((v,i)=>i===0?'<th scope="row">'+escape(v)+'</th>':"<td>"+escape(v)+"</td>").join("")+"</tr>").join("")+'</tbody></table></div>';
}
export function source(asOf:string){
 const date=new Intl.DateTimeFormat("es-ES",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Madrid"}).format(new Date(asOf));
 return '<p class="source" role="status">Google Sheets · Actualizado '+escape(date)+' (Madrid) · Solo lectura</p>';
}

export function membershipDirectory(members:readonly WebMembershipView[],enrollmentEnabled=false){
 const enabled=members.filter(m=>m.enabled).length;
 let staffIndex=0;
 const accounts=members.map(m=>({member:m,label:m.self?"Tu cuenta":"Empleado "+(++staffIndex)}));
 return '<p class="source" role="status">Política de acceso del espacio privado · '+(enrollmentEnabled?"Creación supervisada de cuentas":"Solo lectura")+'</p>'+
 '<div class="metrics">'+metric("Cuentas configuradas",members.length,"Miembros del espacio empresarial")+metric("Habilitadas",enabled,"Según la política de acceso")+metric("Deshabilitadas",members.length-enabled,"Sin acceso al espacio")+'</div>'+
 '<section aria-labelledby="membership-title"><h2 id="membership-title">Directorio de usuarios</h2>'+
 table(["Cuenta","Rol","Estado configurado","Módulos permitidos"],accounts.map(({member:m,label})=>[label,roles[m.role],m.enabled?"Habilitada":"Deshabilitada",m.modules.map(v=>labels[v]).join(", ")||"Ninguno"]),"Miembros autorizados del espacio")+'<details class="notice membership-technical"><summary>Referencias técnicas de identidad</summary><p>La numeración es únicamente orientativa en esta vista. La referencia de identidad es el identificador de cada cuenta.</p>'+table(["Cuenta","Referencia de identidad"],accounts.map(({member:m,label})=>[label,m.subject]),"Identificadores de cuentas")+'</details></section>'+
 '<section class="notice"><h2>Gestión de acceso</h2><p>El directorio muestra la política configurada en Mobility Manager, no el estado de las cuentas o sesiones en Keycloak. Una cuenta habilitada también necesita autenticarse correctamente.</p>'+(enrollmentEnabled?'<p>La edición y desactivación de cuentas todavía no están disponibles.</p>':'<p>La creación, edición, asignación de roles y desactivación de cuentas todavía no están disponibles.</p>')+'</section>';
}

export function clientReviewForms(csrf:string){
 const hidden='<input type="hidden" name="csrf" value="'+escape(csrf)+'">';
 return '<section class="notice"><h2>Alta de cliente</h2><form method="post" action="/app/clients">'+hidden+'<input type="hidden" name="action" value="create"><div class="calc-fields"><label>Nombre o empresa<input name="name" required maxlength="160" autocomplete="off"></label><label>Línea<select name="line" required><option>Transportes</option><option>Automoción</option><option>Ambas</option></select></label></div><p>Estado inicial: Identificado.</p><button class="primary">Revisar alta</button></form></section>'+
 '<section class="notice"><h2>Cambiar nombre de cliente</h2><form method="post" action="/app/clients">'+hidden+'<input type="hidden" name="action" value="rename"><div class="calc-fields"><label>ID cliente<input name="clientId" required maxlength="80"></label><label>Nuevo nombre<input name="name" required maxlength="160"></label></div><p><button class="primary">Revisar modificación</button></p></form></section>';
}
export function clientReviewPage(result:import("../crm/client-review-view.ts").ClientReviewView){
 if(result.kind==="review")return '<section class="notice"><h2>Revisar cambios</h2><p>No se ha escrito ningún dato. Confirma únicamente si los cambios son correctos.</p>'+table(["Campo","Antes","Después"],result.plan.changes.map(c=>[c.field,c.before,c.after]),"Cambios propuestos")+'<form method="post" action="/app/clients"><input type="hidden" name="action" value="confirm"><input type="hidden" name="csrf" value="'+escape(result.csrf)+'"><button class="primary">Confirmar operación</button></form><p><a href="/app/clients">Cancelar</a></p></section>';
 const o=result.outcome;
 const success=o.transport==="acknowledged"&&o.observation==="expected-state-observed";
 return '<section class="notice"><h2>'+(success?"Resultado esperado verificado":"Revisión necesaria")+'</h2><p>'+(success?"El proveedor confirmó la petición y se observó el estado esperado.":"No vuelvas a enviar la operación. Revisa el resultado registrado antes de cualquier nuevo cambio.")+'</p><p>Referencia: '+escape(o.requestId)+'</p><a href="/app/clients">Volver a Clientes</a></section>';
}

export function staffEnrollmentForm(csrf:string){
 return '<section class="notice"><h2>Crear cuenta</h2><p>El nuevo usuario deberá cambiar su contraseña temporal y configurar la autenticación de doble factor.</p><form method="post" action="/app/users"><input type="hidden" name="action" value="create"><input type="hidden" name="csrf" value="'+escape(csrf)+'"><div class="calc-fields"><label>Nombre<input name="firstName" required maxlength="80"></label><label>Apellidos<input name="lastName" required maxlength="80"></label><label>Correo electrónico<input name="email" type="email" required maxlength="254"></label><label>Rol<select name="role" required><option value="" selected disabled>Seleccionar perfil</option>'+["admin","commercial","operator","driver","accounting","reader"].map(r=>'<option value="'+r+'">'+escape(roles[r as WebRole])+'</option>').join("")+'</select></label></div><p><button class="primary">Revisar nueva cuenta</button></p></form></section>';
}
export function staffEnrollmentPage(result:import("../auth/staff-enrollment-view.ts").StaffEnrollmentView){
 if(result.kind==="review")return '<section class="notice"><h2>Revisar nueva cuenta</h2>'+table(["Campo","Valor"],[["Nombre",result.input.firstName+" "+result.input.lastName],["Correo / usuario",result.input.email],["Rol",roles[result.input.role]],["Primer acceso","Cambio de contraseña y MFA obligatorios"]],"Cuenta propuesta")+'<form method="post" action="/app/users"><input type="hidden" name="action" value="confirm"><input type="hidden" name="csrf" value="'+escape(result.csrf)+'"><button class="primary">Crear cuenta</button></form><p><a href="/app/users">Cancelar</a></p></section>';
 if(result.kind==="review-required")return '<section class="notice"><h2>Revisión necesaria</h2><p>La operación puede haber quedado incompleta. No repitas el alta. Referencia: '+escape(result.requestId)+'</p><a href="/app/users">Volver a Usuarios</a></section>';
 return '<section class="notice"><h2>Cuenta creada</h2><p>Entrega estas credenciales al empleado por un canal seguro. La contraseña temporal se muestra una sola vez.</p><dl><dt>Usuario</dt><dd>'+escape(result.input.email)+'</dd><dt>Contraseña temporal</dt><dd><code>'+escape(result.password)+'</code></dd><dt>Rol</dt><dd>'+escape(roles[result.input.role])+'</dd></dl><p>El empleado debe cambiar la contraseña y configurar MFA.</p><a href="/app/users">Volver a Usuarios</a></section>';
}
