/* L7 TEST - English Plus Starter Unit coverage panel.
   Runs on l7-test.online (same origin as Supabase sign-in).
   Needs #l7-starter-progress and existing L7_ACCOUNTS_CONFIG from Tilda.
   Not a security boundary: public.english_plus_topic_progress RLS enforces permissions. */
(() => {
  'use strict';
  const root = document.getElementById('l7-starter-progress');
  if (!root || root.dataset.ready) return;
  root.dataset.ready = '1';
  const cfg = window.L7_ACCOUNTS_CONFIG || {};
  const items = [
    ['starter-4-5', '4–5', 'Classroom language'],
    ['starter-6', '6', 'In the classroom'],
    ['starter-7', '7', 'be: singular affirmative'],
    ['starter-8', '8', 'Countries and nationalities'],
    ['starter-9', '9', 'be: singular and plural'],
    ['starter-10', '10', 'Numbers'],
    ['starter-11', '11', 'there is / there are']
  ];
  let db, user, profile, classes = [], selectedClass = '', progress = [], selectedTeacher = '', busy = false;
  const node = (tag, cls, label) => {const e=document.createElement(tag);if(cls)e.className=cls;if(label!==undefined)e.textContent=label;return e;};
  const status = (msg, error=false) => {const e=root.querySelector('.l7p-status');if(e){e.textContent=msg;e.style.color=error?'#b91c1c':'#475569';}};
  function render(){
    root.replaceChildren();
    root.append(node('h2','l7p-title','Starter Unit · Topics covered'));
    if (!user || !profile || profile.status !== 'approved'){
      root.append(node('p','l7p-status','Sign in to your approved account on this website to see class progress.'));
      return;
    }
    const teacher = profile.role === 'teacher';
    const top = node('div','l7p-top');
    if (teacher) {
      const label=node('label','','Class: '), sel=node('select','l7p-class');
      for(const c of classes){const o=node('option','',c);o.value=c;sel.append(o);}
      sel.value=selectedClass;
      sel.addEventListener('change',()=>{selectedClass=sel.value;selectedTeacher=user.id;load();});
      label.append(sel);top.append(label);
    } else {
      top.append(node('strong','','Class: '+selectedClass));
      const ids=[...new Set(progress.map(r=>r.teacher_id))];
      if(ids.length>1){
        const label=node('label','',' · Teacher: '),sel=node('select','l7p-teacher');
        for(const [i,id] of ids.entries()){const o=node('option','','Teacher '+(i+1));o.value=id;sel.append(o)}
        sel.value=selectedTeacher;
        sel.addEventListener('change',()=>{selectedTeacher=sel.value;render();});
        label.append(sel);top.append(label);
      }
    }
    root.append(top);
    const rows = progress.filter(r=>r.teacher_id===selectedTeacher);
    const active=new Set(rows.filter(r=>r.completed).map(r=>r.topic_id));
    root.append(node('p','l7p-count',`${active.size} / ${items.length} topics covered`));
    const bar=node('div','l7p-meter');const fill=node('div','l7p-fill');fill.style.width=`${100*active.size/items.length}%`;bar.append(fill);root.append(bar);
    const grid=node('div','l7p-grid');
    for (const [id,page,title] of items) {
      const label=node('label','l7p-item'+(active.has(id)?' complete':''));
      const check=node('input');check.type='checkbox';check.checked=active.has(id);check.disabled=!teacher||busy;
      if(teacher)check.addEventListener('change',async()=>{
        if(busy)return;
        busy=true;
        check.disabled=true;
        const shouldComplete=check.checked;
        try {
          const result=shouldComplete
            ? await db.from('english_plus_topic_progress').upsert({teacher_id:user.id,class_code:selectedClass,topic_id:id,completed:true,completed_at:new Date().toISOString()}, {onConflict:'teacher_id,class_code,topic_id'})
            : await db.from('english_plus_topic_progress').delete().eq('teacher_id',user.id).eq('class_code',selectedClass).eq('topic_id',id);
          if(result.error)throw result.error;
          await load();
        } catch(e) {
          check.checked=!shouldComplete;
          status('Cannot save: '+(e?.message||'Network error'),true);
        } finally {
          busy=false;
          check.disabled=false;
        }
      });
      const text=node('span','','Page '+page+' · '+title);
      label.append(check,text);grid.append(label);
    }
    root.append(grid);
    root.append(node('p','l7p-status',teacher?'Only you can change the topics you covered with this class.':'Your teacher updates these marks. You can view them.'));
  }
  async function load(){
    if(!selectedClass){render();status('No class is assigned to this teacher yet.');return;}
    const q=await db.from('english_plus_topic_progress').select('teacher_id,class_code,topic_id,completed,completed_at').eq('class_code',selectedClass);
    if(q.error){render();status('Cannot load progress: '+q.error.message,true);return;}
    progress=q.data||[];
    if(profile.role==='teacher')selectedTeacher=user.id;
    else if(!progress.some(r=>r.teacher_id===selectedTeacher))selectedTeacher=progress[0]?.teacher_id||'';
    render();
  }
  async function init(){
    if(!cfg.supabaseUrl||!cfg.publishableKey){root.textContent='L7 TEST configuration is missing on this Tilda page.';return;}
    if(!window.supabase?.createClient){
      await new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
        script.onload=resolve;
        script.onerror=()=>reject(new Error('Cannot load Supabase SDK'));
        document.head.append(script);
      });
    }
    db=window.supabase.createClient(cfg.supabaseUrl,cfg.publishableKey);
    const a=await db.auth.getUser();
    user=a.data?.user;
    if(!user){render();return;}
    const p=await db.from('profiles').select('id,role,status,class_code').eq('id',user.id).single();
    if(p.error){root.textContent='Profile not available: '+p.error.message;return;}
    profile=p.data;
    if(profile.status!=='approved'){render();return;}
    if(profile.role==='teacher'){
      const r=await db.from('teacher_classes').select('class_code').eq('teacher_id',user.id);
      if(r.error){root.textContent='Class list error: '+r.error.message;return;}
      classes=(r.data||[]).map(x=>x.class_code);
      selectedClass=classes[0]||'';
    }else if(profile.role==='student') selectedClass=profile.class_code;
    else {root.textContent='Student or teacher account required.';return;}
    await load();
  }
  const style=node('style');style.textContent=`
  #l7-starter-progress{background:#fff;border-radius:20px;padding:20px;color:#21324c;border:1px solid #d6e0ef;font:17px/1.45 system-ui,Arial,sans-serif;max-width:1450px;margin:12px auto}
  #l7-starter-progress .l7p-title{font-size:clamp(23px,3vw,32px);margin:0 0 12px}
  #l7-starter-progress .l7p-top{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:10px 0}
  #l7-starter-progress .l7p-class,#l7-starter-progress .l7p-teacher{padding:9px;border:1px solid #bfcede;border-radius:10px;font-size:17px}
  #l7-starter-progress .l7p-count{font-weight:750;margin:12px 0 6px}
  #l7-starter-progress .l7p-meter{height:12px;background:#e8eef6;overflow:hidden;border-radius:30px}
  #l7-starter-progress .l7p-fill{height:100%;background:#20a15e}
  #l7-starter-progress .l7p-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:10px;margin:16px 0}
  #l7-starter-progress .l7p-item{display:flex;align-items:center;gap:10px;padding:12px;border-radius:12px;border:1px solid #d6e0ef;background:#f8fbff}
  #l7-starter-progress .l7p-item.complete{background:#edfcf2;border-color:#94dcb0}
  #l7-starter-progress .l7p-item input{width:22px;height:22px;accent-color:#17a45b}
  #l7-starter-progress .l7p-status{color:#64748b;font-size:14px}
  `;root.before(style);
  init().catch(e=>{root.textContent='Cannot initialize progress: '+e.message;});
})();
