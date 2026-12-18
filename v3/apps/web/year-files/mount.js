// The caller owns persistence and the lifetime of this view.
Store.erzeugeXBRL = async function (u,a,format) {
  const instance = format==='instanz'
  const result = instance ? Xbrl.erzeugeXBRL(u || {}, a) : Xbrl.erzeugeEBilanz(u || {},a)
  return {...result, dateiname:(instance?'xbrl-instanz_':'ebilanz_')+(a.id||'abschluss')+'.xml'}
}
Store.validiere = async function(u,a) {
  const instance=Xbrl.erzeugeXBRL(u||{},a)
  const result=await BrowserValidate.pruefe(instance.xml,u||{},a)
  return {...result,warnungen:[...(result.warnungen||[]),...(instance.warnungen||[])]}
}
async function aktualisiereBackup(){
 const b=await Store.backupStatus()
 const el=document.getElementById('backupInfo')
 if(!el||signal.aborted)return
 el.textContent=b.exportiertAm?'OBZ vom '+datumDe(b.exportiertAm.slice(0,10))+' · '+b.aenderungen+' Änderungen seitdem':'Noch keine OBZ-Datei gespeichert'
}
function nachSpeichern() {
  if(!BackupHandle || !FileIO.unterstuetztPicker)return aktualisiereBackup()
  return schreibeBackup(BackupHandle).then(aktualisiereBackup,fehlerToast)
}
Store.onSave(() => nachSpeichern().catch(fehlerToast))
let navigationReady=false, pendingNavigation=Promise.resolve()
function saveNavigation(){
  if(!navigationReady || !AppConfig.features['persistent-context'] || !Store.remember)return
  const c={mandantId:S.aktiverMandant,abschlussId:S.aktiv?.id||null,view:S.view}
  pendingNavigation=pendingNavigation.then(()=>Store.remember(c)).catch(fehlerToast)
}
async function boot(){
  DateUI.configure(AppConfig.dateFormat)
  if(AppConfig.customDates) DateUI.install(document,signal)
  for(const name of ['light-blue-buttons','light-pink-buttons'])
    document.body.classList.toggle(name,AppConfig.features[name])
  const context=AppConfig.features['persistent-context'] && Store.restore
  if(context && (await Store.ladeState()).mandanten.some(m=>m.id===context.mandantId)){
    await ladeMandantState(context.mandantId,'start')
    const closing=context.abschlussId ? await Store.ladeAbschluss(context.abschlussId) : null
    if(!context.abschlussId || closing){
      const page=Navigation.verfuegbar(closing).find(p=>p.id===context.view)
      if(page){ S.aktiv=closing; setView(page.id) }
    }
  } else await ladeMandantState(Store.getMandant(),'start')
  navigationReady=true
  if(initial && initial!=='start'){
    const view=Navigation.verfuegbar(Navigation.aktuell()).find(v=>v.id===initial)
    if(view)await Navigation.oeffnen(view,Navigation.aktuell())
    initial=null
  } else saveNavigation()
}
document.getElementById('leave').onclick=()=>mitSpeichern(leave)
if(Store.beispiel){
  document.getElementById('beispielHinweis').hidden=false
  document.getElementById('beenden').onclick=()=>mitSpeichern(leave)
}
document.getElementById('appVersion').textContent='OpenBilanz '+version+' · Jahresakten'
document.getElementById('datenHinweis').textContent=Store.label
const tools=document.getElementById('backupLeiste')
tools.hidden=false
tools.innerHTML='<button class="btn-mini" id="btnSichern">Jahresakten als OBZ sichern</button><div class="sidebar-foot-sub" id="backupInfo"></div>'
aktualisiereBackup()
document.getElementById('btnSichern').onclick=()=>mitSpeichern(exportiereBackup)
installRahmen()
installTastatur()
installMausrad()
window.addEventListener('beforeunload', e=>{
  if(speicherungLaeuft||abschlussGeaendert||stammdatenGeaendert||Store.saving()){e.preventDefault();e.returnValue=true}
},{signal})
window.addEventListener('unhandledrejection', e=>fehlerToast(e.reason),{signal})
return boot()
