/* L7 TEST Accounts v3 — staged 5A/6A group-aware teacher Accounts.
   Uses the existing Tilda window.L7_ACCOUNTS_CONFIG and shared Supabase session.
   Server checks teacher group assignments; RLS limits profile changes.
   Never put service-role credentials or student password lists in this file. */
(() => {
  'use strict';
  const root = document.getElementById('l7-accounts');
  if (!root || root.dataset.ready === '1') return;
  root.dataset.ready = '1';
  const cfg = window.L7_ACCOUNTS_CONFIG || {};
  const INTERNAL_DOMAIN = 'students.l7-test.online';
  const LOGIN_PATTERN = /^[a-z0-9][a-z0-9_-]{2,18}[a-z0-9]$/;
  const ENABLED_CLASSES = ['5A', '6A']; // Stage 1: do not expose other classes yet.
  const state = {
    client:null, user:null, profile:null, students:[], teacherClasses:[],
    view:'student', teacherForm:'login', busy:false, notice:'', isError:false,
    importRows:[], importErrors:[], resettingId:null, selectedClass:null,
    authorizedGroups:{}, loadingClass:false
  };
  const $ = s => root.querySelector(s);
  const esc = x => String(x ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const normalizedLogin = x => String(x || '').trim().toLowerCase();
  const emailFor = username => `${username}@${INTERNAL_DOMAIN}`;
  const statusLabel = {pending:'Pending',approved:'Approved',rejected:'Rejected'};

  function notice(text, error=false) {state.notice=String(text);state.isError=error;render();}
  function banner(){return state.notice ? `<div class="l7-status show ${state.isError?'error':'success'}" role="status">${esc(state.notice)}</div>` : '';}
  function field(label,name,type='text',autofill='',extra='') {
    return `<div class="l7-field"><label for="l7-${esc(name)}">${esc(label)}</label><input id="l7-${esc(name)}" name="${esc(name)}" type="${esc(type)}" ${autofill?`autocomplete="${esc(autofill)}"`:''} ${extra} required></div>`;
  }
  function tabs(){return `<div class="l7-nav l7-auth-tabs" role="group" aria-label="Account type">
      <button class="l7-btn ${state.view==='student'?'':'l7-ghost'}" data-act="tab-student" type="button">Student · Username</button>
      <button class="l7-btn ${state.view==='teacher'?'':'l7-ghost'}" data-act="tab-teacher" type="button">Teacher · Email</button>
    </div>`;}
  function signinScreen(){
    if(state.view==='teacher'){
      const f = state.teacherForm;
      let content;
      if(f==='recover') content = `<h3>Teacher password recovery</h3><p class="l7-muted">A reset link will be sent to your teacher email.</p><form data-form="teacher-recover">${field('Teacher email','email','email','email')}<button class="l7-btn">Send reset link</button></form>`;
      else if(f==='signup') content=`<h3>Create a teacher email account</h3><p class="l7-muted">New accounts start as students/pending. Only the site administrator can grant a teacher role.</p><form data-form="teacher-signup">${field('Your name','name','text','name','minlength="2" maxlength="70"')}${field('Email','email','email','email')}${field('Password (12+ characters)','password','password','new-password','minlength="12"')}<button class="l7-btn l7-wide">Request email account</button></form>`;
      else if(f==='reset') content=`<h3>Set a new teacher password</h3><form data-form="teacher-reset">${field('New password (12+ characters)','password','password','new-password','minlength="12"')}<button class="l7-btn">Save password</button></form>`;
      else content=`<h3>Teacher sign in</h3><p class="l7-muted">Teachers keep their existing email accounts.</p><form data-form="teacher-login">${field('Email address','email','email','email')}${field('Password','password','password','current-password')}<button class="l7-btn l7-wide">Sign in</button></form>`;
      const options=`<div class="l7-row l7-links"><button type="button" class="l7-text-btn" data-act="teacher-login">Sign in</button><button type="button" class="l7-text-btn" data-act="teacher-recover">Forgot password?</button><button type="button" class="l7-text-btn" data-act="teacher-signup">Create account</button></div>`;
      return `<div class="l7-card">${tabs()}${content}${options}</div>`;
    }
    return `<div class="l7-card">${tabs()}<h3>Student sign in</h3><p class="l7-muted">Use the personal username and password given by your teacher. No email is needed.</p>
      <form data-form="student-login">${field('Username','username','text','username','autocapitalize="none" spellcheck="false" minlength="4" maxlength="20" placeholder="e.g. 6a-walitov-a"')}${field('Password','password','password','current-password','minlength="12"')}
      <button class="l7-btn l7-wide">Sign in</button></form><p class="l7-note">Forgot your password? Ask your teacher to reset it. Never share your password with classmates.</p></div>`;
  }
  function classPicker(){
    const classes = ENABLED_CLASSES.filter(c => Boolean(state.authorizedGroups[c]));
    if (!classes.length) return `<div class="l7-card"><h3>Teacher account</h3><p class="l7-muted">Accounts for your assigned classes will be available here soon.</p><button class="l7-btn l7-ghost" data-act="signout" type="button">Sign out</button></div>`;
    const choices = classes.map(code => {
      const info = state.authorizedGroups[code];
      const caption = info ? `Group ${info.groupNumber}` : 'Select class';
      return `<button type="button" class="l7-btn" data-act="select-class" data-class="${esc(code)}" style="margin:5px;min-width:150px">${esc(code)} · ${esc(caption)}</button>`;
    }).join('');
    return `<div class="l7-card"><div class="l7-top"><div><span class="l7-badge approved">Approved teacher</span><h3>${esc(state.profile?.display_name || 'Teacher')}</h3></div><button type="button" data-act="signout" class="l7-btn l7-ghost">Sign out</button></div><div class="l7-section"><h3>Select your class</h3><p class="l7-muted">Only your assigned groups are available. Choose a class to view its students.</p><div class="l7-row" style="display:flex;flex-wrap:wrap;gap:8px">${choices}</div></div></div>`;
  }
  function teacherScreen(){
    const group = state.authorizedGroups[state.selectedClass];
    const pending = state.students.filter(s=>s.status==='pending');
    const lines=state.students.map(s=>`<div class="l7-user-row">
      <div><strong>${esc(s.display_name)}</strong> <span class="l7-badge ${esc(s.status)}">${esc(statusLabel[s.status]||s.status)}</span>${s.is_test_account?' <span class="l7-badge">TEST</span>':''}
        <div class="l7-muted"><code>${esc(s.username||'Email account')}</code> · ${esc(s.class_code)}</div></div>
      <div class="l7-actions">${s.status!=='approved'?`<button type="button" class="l7-btn" data-act="approve" data-id="${esc(s.id)}">Approve</button>`:''}
        ${s.status!=='rejected'?`<button type="button" class="l7-btn l7-danger" data-act="reject" data-id="${esc(s.id)}">Reject</button>`:''}
        ${s.username?`<button type="button" class="l7-btn l7-ghost" data-act="reset" data-id="${esc(s.id)}">Reset password</button>`:''}
      </div></div>`).join('') || '<p class="l7-muted">No student accounts yet.</p>';
    const preview = state.importRows.length ? `<div class="l7-preview"><p><strong>${state.importRows.length} students ready to create</strong> (passwords hidden)</p>
      <div class="l7-preview-list">${state.importRows.map(s=>`<div>${esc(s.name)} · <code>${esc(s.username)}</code></div>`).join('')}</div>
      <button type="button" class="l7-btn" data-act="create-batch">Create these accounts</button>
      <button type="button" class="l7-btn l7-ghost" data-act="clear-batch">Cancel</button></div>` : '';
    const resetStudent=state.students.find(s=>s.id===state.resettingId);
    const resetBlock=resetStudent?`<div class="l7-reset-panel"><h3>New password for ${esc(resetStudent.display_name)}</h3>
        <form data-form="reset-student">${field('New password (12+ characters)','newPassword','password','new-password','minlength="12"')}<button class="l7-btn">Save new password</button>
        <button type="button" class="l7-btn l7-ghost" data-act="cancel-reset">Cancel</button></form>
        <p class="l7-muted">Write the password down securely before submitting: it cannot be read back from Supabase.</p></div>`:'';
    return `<div class="l7-card"><div class="l7-top"><div><span class="l7-badge approved">Approved teacher · ${esc(state.selectedClass)} · Group ${esc(group?.groupNumber ?? '?')}</span><h3>${esc(state.profile?.display_name||'Teacher')}</h3></div><div class="l7-row" style="display:flex;gap:8px;flex-wrap:wrap"><button class="l7-btn l7-ghost" data-act="back-classes" type="button">← All classes</button><button class="l7-btn l7-ghost" data-act="signout" type="button">Sign out</button></div></div>
      <div class="l7-section"><h3>Create student accounts</h3><p class="l7-muted">Import the private CSV given by L7 TEST. New students will be Pending until you approve them.</p>
      <label for="l7-csv">Choose the private CSV file</label><input id="l7-csv" type="file" accept=".csv,text/csv,text/plain">
      <p class="l7-muted l7-small">Required columns: name, username, password. The passwords are sent only to the Supabase student administration function, never to GitHub.</p>${preview}</div>
      ${resetBlock}
      <div class="l7-section"><div class="l7-top"><h3>Students (${state.students.length})</h3>${pending.length?`<button type="button" class="l7-btn l7-ghost" data-act="approve-all">Approve all pending (${pending.length})</button>`:''}</div>
        <p class="l7-muted">Newly created accounts do not get test access until Approved.</p>${lines}</div>
      </div>`;
  }
  function studentScreen(){
    const p=state.profile||{};
    return `<div class="l7-card"><div class="l7-top"><div><span class="l7-badge ${esc(p.status)}">${esc(statusLabel[p.status]||p.status||'Student')}</span><h3>Hello, ${esc(p.display_name||'Student')}!</h3></div>
      <button type="button" class="l7-btn l7-ghost" data-act="signout">Sign out</button></div>
      <p>Class: <strong>${esc(p.class_code||'')}</strong>${p.username?` · Username: <strong>${esc(p.username)}</strong>`:''}</p>
      ${p.status==='approved'?'<p>Your account is approved. Open your class page to access the available activities.</p>':p.status==='pending'?'<p>Your account has been created. Please wait for your teacher to approve it before starting a test.</p>':'<p>Your account is not approved. Contact your teacher.</p>'}</div>`;
  }
  function render(){
    const setup = !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(String(cfg.supabaseUrl||'')) || !String(cfg.publishableKey||'').trim() || /REPLACE|YOUR_KEY/i.test(String(cfg.publishableKey||''));
    let content;
    if (setup) content = `<div class="l7-card l7-setup">The existing Supabase URL and publishable key must remain in the Tilda T123 configuration.</div>`;
    else if (!state.user) content = signinScreen();
    else if (state.profile?.role === 'teacher') {
      if (state.profile.status !== 'approved') {
        content = `<div class="l7-card"><h3>Teacher account</h3><p class="l7-muted">Your teacher account has not been approved.</p><button class="l7-btn l7-ghost" data-act="signout" type="button">Sign out</button></div>`;
      } else {
        content = state.selectedClass ? teacherScreen() : classPicker();
      }
    } else content = studentScreen();
    const subtitle = state.selectedClass
      ? `Class ${esc(state.selectedClass)} · Group ${esc(state.authorizedGroups[state.selectedClass]?.groupNumber ?? '?')} · Secure student accounts`
      : 'Secure student accounts';
    root.innerHTML = `<div class="l7-shell"><div class="l7-head"><div class="l7-kicker">L7 TEST · Accounts</div><h2>Welcome to L7 TEST</h2><p>${subtitle}</p></div>${banner()}${content}</div>`;
  }
  function parseCSV(text){
    const table=[];let row=[],cell='',inside=false;
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(inside){if(c==='"' && text[i+1]==='"'){cell+='"';i++;}else if(c==='"')inside=false;else cell+=c;}
      else if(c==='"')inside=true;
      else if(c===','){row.push(cell);cell='';}
      else if(c==='\n'){row.push(cell);table.push(row);row=[];cell='';}
      else if(c!=='\r')cell+=c;
    }
    if(inside) throw new Error('CSV has an unclosed quote.');
    if(cell||row.length){row.push(cell);table.push(row);}
    if(!table.length) throw new Error('CSV is empty.');
    const keys=table.shift().map(k=>k.replace(/^\uFEFF/,'').trim().toLowerCase());
    const ix={name:keys.indexOf('name'),username:keys.indexOf('username'),password:keys.indexOf('password')};
    if(Object.values(ix).some(n=>n<0))throw new Error('CSV needs: name,username,password columns.');
    const entries=table.filter(r=>r.some(v=>v.trim())).map(r=>({name:(r[ix.name]||'').trim(),username:normalizedLogin(r[ix.username]),password:r[ix.password]||''}));
    if(!entries.length||entries.length>15)throw new Error('Please import 1–15 students at a time.');
    if(entries.some(r=>r.name.length<2||r.name.length>70||!LOGIN_PATTERN.test(r.username)||r.password.length<12||r.password.length>72))
      throw new Error('Check student names, usernames (4–20) and passwords (12+).');
    if(new Set(entries.map(r=>r.username)).size!==entries.length)throw new Error('Duplicate username in CSV.');
    return entries;
  }
  // Direct fetch avoids SDK FunctionsFetchError observed in the L7 access tests.
  // No secret keys or bearer tokens are logged or placed in rendered HTML.
  async function callTeacher(payload){
    if (!state.client || state.profile?.role !== 'teacher' || state.profile?.status !== 'approved')
      throw new Error('Approved teacher account required.');
    const {data, error} = await state.client.auth.getSession();
    if (error || !data?.session?.access_token) throw new Error('Teacher session expired. Please sign in again.');
    const response = await fetch(String(cfg.supabaseUrl).replace(/\/$/, '') + '/functions/v1/smart-action', {
      method:'POST',
      headers:{
        'Content-Type':'application/json',
        'Authorization':'Bearer ' + data.session.access_token,
        'apikey':String(cfg.publishableKey)
      },
      body:JSON.stringify(payload)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `Student administration error (HTTP ${response.status}).`);
    if (body.error) throw new Error(body.error);
    return body;
  }
  async function getTeacherClasses(){
    const c=await state.client.from('teacher_classes').select('class_code').eq('teacher_id',state.user.id);
    if(c.error) throw c.error;
    state.teacherClasses=(c.data||[]).map(x=>x.class_code);
    state.authorizedGroups={};
    // The server, not a client-supplied group ID, resolves the teacher's group.
    for(const classCode of ENABLED_CLASSES.filter(c=>state.teacherClasses.includes(c))){
      try {
        const result=await callTeacher({action:'checkTeacherAccess',classCode});
        if(result.ok && result.classCode===classCode && Number.isInteger(result.groupNumber))
          state.authorizedGroups[classCode]={groupNumber:result.groupNumber};
      } catch (_) { /* A missing/denied group is not made selectable. */ }
    }
  }
  async function getStudents(){
    if(!state.client || !state.user || state.profile?.role!=='teacher')return;
    const classCode=state.selectedClass;
    if(!classCode || !state.authorizedGroups[classCode]){state.students=[];return;}
    // RLS on profiles must limit this result to the teacher's assigned GROUP.
    const q=await state.client.from('profiles')
      .select('id,display_name,role,status,class_code,username,is_test_account')
      .eq('class_code',classCode).eq('role','student').order('display_name');
    if(q.error) throw q.error;
    state.students=q.data||[];
  }
  async function refreshUser(){
    const r=await state.client.auth.getUser();
    if(r.error || !r.data?.user){
      state.user=null;state.profile=null;state.students=[];state.teacherClasses=[];
      state.selectedClass=null;state.authorizedGroups={};render();return;
    }
    state.user=r.data.user;
    state.teacherClasses=[];
    state.students=[];
    state.selectedClass=null;
    state.authorizedGroups={};
    const p=await state.client.from('profiles').select('id,display_name,role,status,class_code,username')
      .eq('id',state.user.id).single();
    if(p.error){state.user=null;state.profile=null;notice('Profile is not available. Please sign in again.',true);return;}
    state.profile=p.data;
    if(p.data.role==='teacher' && p.data.status==='approved') await getTeacherClasses();
    render();
  }
  async function doAction(action,button){
    if(action==='tab-student'||action==='tab-teacher'){
      state.view=action.split('-')[1];state.notice='';state.teacherForm='login';render();return;
    }
    if(action.startsWith('teacher-')){state.teacherForm=action.slice(8);state.notice='';render();return;}
    if(action==='signout'){
      const r=await state.client.auth.signOut();if(r.error)throw r.error;
      state.user=null;state.profile=null;state.students=[];state.teacherClasses=[];state.view='student';state.importRows=[];
      state.selectedClass=null;state.authorizedGroups={};
      notice('Signed out successfully.');return;
    }
    if(action==='select-class'){
      const classCode=button.dataset.class;
      if(!state.authorizedGroups[classCode]) throw new Error('You are not assigned to this group.');
      state.selectedClass=classCode;state.students=[];state.importRows=[];state.resettingId=null;
      state.notice='';await getStudents();render();return;
    }
    if(action==='back-classes'){
      state.selectedClass=null;state.students=[];state.importRows=[];state.resettingId=null;
      state.notice='';render();return;
    }
    if(action==='clear-batch'){state.importRows=[];notice('Student import cancelled.');return;}
    if(action==='cancel-reset'){state.resettingId=null;render();return;}
    if(action==='reset'){state.resettingId=button.dataset.id;state.notice='';render();return;}
    if(action==='create-batch'){
      if(state.busy)return;state.busy=true;button.disabled=true;
      try{
        if(!state.selectedClass || !state.authorizedGroups[state.selectedClass]) throw new Error('Select an assigned class first.');
        if(!window.confirm(`Create ${state.importRows.length} student accounts in ${state.selectedClass} / Group ${state.authorizedGroups[state.selectedClass].groupNumber}?`))return;
        const r=await callTeacher({action:'createStudents',classCode:state.selectedClass,students:state.importRows});
        const results=r.results||[];
        if(!Array.isArray(results)) throw new Error('Unexpected server response. Check Supabase before retrying.');
        const succeeded = new Set(results.filter(x=>x.ok).map(x=>x.username));
        const failures=results.filter(x=>!x.ok).map(x=>`${x.username}: ${x.error}`).join('\n');
        // Keep unsuccessful CSV entries for review, never auto-retry an uncertain batch.
        state.importRows=state.importRows.filter(x=>!succeeded.has(x.username));
        await getStudents();
        notice(`Created: ${r.created||0}. Failed: ${r.failed||0}.${failures?' '+failures:''}${r.stopped?' Import stopped; check Supabase before retrying.':''}`,(r.failed||0)>0 || Boolean(r.stopped));
      } finally {state.busy=false;}
      return;
    }
    if(action==='approve'||action==='reject'||action==='approve-all'){
      const next=action==='reject'?'rejected':'approved';
      const ids=action==='approve-all'?state.students.filter(x=>x.status==='pending').map(x=>x.id):[button.dataset.id];
      if(!ids.length)return;
      if(action==='approve-all' && !window.confirm(`Approve ${ids.length} pending student accounts?`))return;
      if(!state.selectedClass || !state.authorizedGroups[state.selectedClass]) throw new Error('Select an assigned class first.');
      const q=await state.client.from('profiles').update({status:next}).in('id',ids).eq('role','student').eq('class_code',state.selectedClass).select('id');
      if(q.error || (q.data||[]).length!==ids.length)throw new Error(q.error?.message||'Status was not updated for all students.');
      await getStudents();notice('Student access updated.');return;
    }
  }
  root.addEventListener('click',async event=>{
    const btn=event.target.closest('[data-act]');if(!btn||!root.contains(btn))return;
    if(btn.disabled || (state.busy && !['clear-batch'].includes(btn.dataset.act)))return;
    try{await doAction(btn.dataset.act,btn);}catch(e){notice(e?.message||'Request failed.',true);}
  });
  root.addEventListener('change',async event=>{
    if(event.target.id!=='l7-csv')return;
    const file=event.target.files?.[0];if(!file)return;
    try{
      if(file.size>15000)throw new Error('CSV file is too large.');
      state.importRows=parseCSV(await file.text());
      state.notice='Review the names and usernames below before creating accounts.';state.isError=false;render();
    }catch(e){state.importRows=[];notice(e.message,true);}
  });
  root.addEventListener('submit',async event=>{
    const form=event.target.closest('[data-form]');if(!form)return;
    event.preventDefault();if(state.busy)return;
    state.busy=true;
    const btn=form.querySelector('[type="submit"],button:not([type])');if(btn)btn.disabled=true;
    const data=new FormData(form);
    const email=String(data.get('email')||'').trim();
    const pw=String(data.get('password')||'');
    try{
      let r;
      switch(form.dataset.form){
        case 'student-login': {
          const username=normalizedLogin(data.get('username'));
          if(!LOGIN_PATTERN.test(username))throw new Error('Username format is incorrect.');
          r=await state.client.auth.signInWithPassword({email:emailFor(username),password:pw});
          if(r.error)throw new Error('Incorrect username or password.');
          state.view='student';state.notice='';await refreshUser();break;
        }
        case 'teacher-login': {
          r=await state.client.auth.signInWithPassword({email,password:pw});
          if(r.error)throw r.error;
          state.view='teacher';state.notice='';await refreshUser();break;
        }
        case 'teacher-signup': {
          const name=String(data.get('name')||'').trim();
          if(name.length<2)throw new Error('Enter your name.');
          r=await state.client.auth.signUp({email,password:pw,options:{data:{display_name:name},emailRedirectTo:location.origin+location.pathname}});
          if(r.error)throw r.error;
          state.teacherForm='login';notice('Check your teacher email. A site administrator must assign and approve the teacher role.');break;
        }
        case 'teacher-recover': {
          r=await state.client.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});
          if(r.error)throw r.error;
          state.teacherForm='login';notice('If the email exists, a password reset link will be sent.');break;
        }
        case 'teacher-reset': {
          if(pw.length<12)throw new Error('Password must have at least 12 characters.');
          r=await state.client.auth.updateUser({password:pw});if(r.error)throw r.error;
          state.teacherForm='login';notice('Password updated.');break;
        }
        case 'reset-student': {
          const newPassword=String(data.get('newPassword')||'');
          if(newPassword.length<12)throw new Error('Password needs 12 characters.');
          await callTeacher({action:'resetStudentPassword',classCode:state.selectedClass,studentId:state.resettingId,password:newPassword});
          state.resettingId=null;notice('Password changed. Give the NEW password privately to the student.');break;
        }
      }
    }catch(e){notice(e?.message||'Request failed.',true)}
    finally{state.busy=false;if(btn&&btn.isConnected)btn.disabled=false;}
  });
  async function init(){
    render();
    if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(String(cfg.supabaseUrl||'')) || !cfg.publishableKey)return;
    try {
      if(!window.supabase?.createClient)await new Promise((resolve,reject)=>{
        const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
        s.onload=resolve;s.onerror=()=>reject(new Error('Cannot load Supabase SDK.'));document.head.appendChild(s);
      });
      state.client=window.supabase.createClient(cfg.supabaseUrl,cfg.publishableKey);
      state.client.auth.onAuthStateChange(event=>{
        if(event==='PASSWORD_RECOVERY'){state.view='teacher';state.teacherForm='reset';render();}
        if(event==='SIGNED_OUT'){state.user=null;state.profile=null;state.students=[];state.teacherClasses=[];state.selectedClass=null;state.authorizedGroups={};render();}
      });
      await refreshUser();
    }catch(e){notice(`Connection problem: ${e.message}`,true);}
  }
  init();
})();
