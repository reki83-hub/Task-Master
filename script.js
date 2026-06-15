(function(){
  // ─── STATE ───────────────────────────────────────────────────────────────────
  var user=null, tasks=[], events={}, scheduleBlocks=[],
      timerInterval=null, timerTotal=0, timerRemaining=0, timerRunning=false,
      activeTimerTask=null, calendarDate=new Date(), selectedCalDate=null,
      alarmCheckInterval=null, firedAlarms={},
      ringLoopInterval=null, ringLoopTimeout=null;

  // ─── RINGTONES ───────────────────────────────────────────────────────────────
  // Each tone is a function(ctx) that plays a sound using Web Audio API
  var RINGTONES = {
    "Classic Beep": function(ctx, stage) {
      var freq = stage==="now" ? 880 : stage==="5min" ? 660 : 440;
      for (var i=0; i<3; i++) {
        (function(delay){
          var o=ctx.createOscillator(), g=ctx.createGain();
          o.connect(g); g.connect(ctx.destination);
          o.type="sine"; o.frequency.value=freq;
          g.gain.setValueAtTime(0, ctx.currentTime+delay);
          g.gain.linearRampToValueAtTime(0.4, ctx.currentTime+delay+0.05);
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime+delay+0.4);
          o.start(ctx.currentTime+delay);
          o.stop(ctx.currentTime+delay+0.4);
        })(i*0.5);
      }
    },
    "Bell": function(ctx, stage) {
      var freq = stage==="now" ? 1047 : stage==="5min" ? 880 : 659;
      for (var i=0; i<2; i++) {
        (function(delay){
          var o=ctx.createOscillator(), g=ctx.createGain();
          o.connect(g); g.connect(ctx.destination);
          o.type="sine"; o.frequency.value=freq;
          g.gain.setValueAtTime(0.5, ctx.currentTime+delay);
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime+delay+1.2);
          o.start(ctx.currentTime+delay);
          o.stop(ctx.currentTime+delay+1.2);
        })(i*1.4);
      }
    },
    "Chime": function(ctx, stage) {
      var notes = stage==="now" ? [523,659,784,1047] : stage==="5min" ? [523,659,784] : [523,659];
      notes.forEach(function(freq, i){
        var o=ctx.createOscillator(), g=ctx.createGain();
        o.connect(g); g.connect(ctx.destination);
        o.type="triangle"; o.frequency.value=freq;
        g.gain.setValueAtTime(0, ctx.currentTime+i*0.18);
        g.gain.linearRampToValueAtTime(0.35, ctx.currentTime+i*0.18+0.04);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime+i*0.18+0.7);
        o.start(ctx.currentTime+i*0.18);
        o.stop(ctx.currentTime+i*0.18+0.7);
      });
    },
    "Buzz": function(ctx, stage) {
      var freq = stage==="now" ? 200 : stage==="5min" ? 150 : 120;
      for (var i=0; i<4; i++) {
        (function(delay){
          var o=ctx.createOscillator(), g=ctx.createGain();
          o.connect(g); g.connect(ctx.destination);
          o.type="sawtooth"; o.frequency.value=freq;
          g.gain.setValueAtTime(0.3, ctx.currentTime+delay);
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime+delay+0.15);
          o.start(ctx.currentTime+delay);
          o.stop(ctx.currentTime+delay+0.15);
        })(i*0.2);
      }
    },
    "Gentle": function(ctx, stage) {
      var freq = stage==="now" ? 528 : stage==="5min" ? 432 : 396;
      var o=ctx.createOscillator(), g=ctx.createGain();
      o.connect(g); g.connect(ctx.destination);
      o.type="sine"; o.frequency.value=freq;
      g.gain.setValueAtTime(0, ctx.currentTime);
      g.gain.linearRampToValueAtTime(0.3, ctx.currentTime+0.3);
      g.gain.setValueAtTime(0.3, ctx.currentTime+0.8);
      g.gain.linearRampToValueAtTime(0, ctx.currentTime+1.2);
      o.start(); o.stop(ctx.currentTime+1.2);
    }
  };

  var selectedRingtone = localStorage.getItem("tm_ringtone") || "Classic Beep";

  function playRingtone(stage) {
    try {
      var ctx = new(window.AudioContext||window.webkitAudioContext)();
      var fn = RINGTONES[selectedRingtone] || RINGTONES["Classic Beep"];
      fn(ctx, stage);
    } catch(e) { console.warn("Audio error:", e); }
  }

  // ─── STORAGE ─────────────────────────────────────────────────────────────────
  function load(){
    try{ user=JSON.parse(localStorage.getItem("tm_user"))||null; }catch(e){}
    try{ tasks=JSON.parse(localStorage.getItem("tm_tasks"))||[]; }catch(e){}
    try{ events=JSON.parse(localStorage.getItem("tm_events"))||{}; }catch(e){}
    try{ scheduleBlocks=JSON.parse(localStorage.getItem("tm_schedule"))||[]; }catch(e){}
  }
  function save(){
    localStorage.setItem("tm_tasks",JSON.stringify(tasks));
    localStorage.setItem("tm_events",JSON.stringify(events));
    localStorage.setItem("tm_schedule",JSON.stringify(scheduleBlocks));
  }
  load();

  // ─── HELPERS ─────────────────────────────────────────────────────────────────
  function pad(n){ return String(n).padStart(2,"0"); }
  function todayStr(){ var d=new Date(); return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate()); }

  // Returns current time as total minutes since midnight  ← KEY FIX: use seconds too for precision
  function nowMin(){ var d=new Date(); return d.getHours()*60+d.getMinutes(); }

  // Convert AM/PM inputs → total minutes since midnight
  function ampmToMin(h, m, ampm){
    var hour=parseInt(h)||12, min=parseInt(m)||0;
    if(ampm==="PM" && hour!==12) hour+=12;
    if(ampm==="AM" && hour===12) hour=0;
    return hour*60+min;
  }

  // Format for display
  function ampmDisplay(h, m, ampm){
    return pad(parseInt(h)||12)+":"+pad(parseInt(m)||0)+" "+ampm;
  }

  function greeting(){ var h=new Date().getHours(); return h<12?"Good morning!":h<17?"Good afternoon!":"Good evening!"; }
  function initials(n){ return n?n.split(" ").map(function(w){return w[0];}).join("").toUpperCase().slice(0,2):"U"; }

  // ─── DARK MODE ───────────────────────────────────────────────────────────────
  var darkBtn=document.getElementById("dark-toggle");
  if(localStorage.getItem("tm_dark")==="1"){ document.body.classList.add("dark"); darkBtn.textContent="☀️"; }
  darkBtn.onclick=function(){
    document.body.classList.toggle("dark");
    var d=document.body.classList.contains("dark");
    darkBtn.textContent=d?"☀️":"🌙";
    localStorage.setItem("tm_dark",d?"1":"0");
  };

  // ─── SCREENS ─────────────────────────────────────────────────────────────────
  var sLogin=document.getElementById("screen-login");
  var sApp=document.getElementById("screen-app");

  function showApp(){
    startClock();
    sLogin.classList.remove("active");
    sApp.classList.add("active");
    document.getElementById("header-greeting").textContent=greeting();
    document.getElementById("header-name").textContent=user.name;
    document.getElementById("header-avatar").textContent=initials(user.name);
    renderAll();
    startAlarmChecker();
  }
  function showLogin(){
    sApp.classList.remove("active");
    sLogin.classList.add("active");
    stopAlarmChecker();
  }

  if(user) showApp();

  // ─── LIVE CLOCK ──────────────────────────────────────────────────────────────
  function startClock(){
    function tick(){
      var d=new Date(), h=d.getHours(), m=d.getMinutes();
      var ampm=h>=12?"PM":"AM", h12=h%12||12;
      var el=document.getElementById("live-clock");
      if(el) el.textContent=pad(h12)+":"+pad(m)+" "+ampm;
    }
    tick();
    setInterval(tick,1000);
  }

  // ─── LOGIN ───────────────────────────────────────────────────────────────────
  document.getElementById("login-btn").onclick=function(){
    var name=document.getElementById("login-name").value.trim();
    var email=document.getElementById("login-email").value.trim()||"user@taskmaster.com";
    var err=document.getElementById("login-error");
    if(!name){ err.textContent="Please enter your name."; return; }
    err.textContent="";
    user={name:name,email:email};
    localStorage.setItem("tm_user",JSON.stringify(user));
    showApp();
  };
  document.getElementById("goto-signup").onclick=function(){
    document.getElementById("login-btn").textContent="Create Account →";
  };
  document.getElementById("logout-btn").onclick=function(){
    if(confirm("Logout?")){
      user=null;
      localStorage.removeItem("tm_user");
      showLogin();
    }
  };

  // ─── NAV TABS ────────────────────────────────────────────────────────────────
  var navBtns=document.querySelectorAll(".nav-btn");
  navBtns.forEach(function(btn){
    btn.onclick=function(){
      navBtns.forEach(function(b){ b.classList.remove("active"); });
      btn.classList.add("active");
      document.querySelectorAll(".tab-content").forEach(function(t){
        t.classList.remove("active"); t.classList.add("hidden");
      });
      var tab=document.getElementById("tab-"+btn.dataset.tab);
      tab.classList.remove("hidden"); tab.classList.add("active");
      if(btn.dataset.tab==="calendar") renderCalendar();
      if(btn.dataset.tab==="schedule") renderSchedule();
      if(btn.dataset.tab==="profile")  renderProfile();
    };
  });

  function renderAll(){ renderCalStrip(); renderTasks(); renderProgress(); }

  // ─── CAL STRIP ───────────────────────────────────────────────────────────────
  function renderCalStrip(){
    var strip=document.getElementById("cal-strip");
    strip.innerHTML="";
    var today=new Date();
    var days=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
    for(var i=-1;i<=5;i++){
      var d=new Date(today); d.setDate(today.getDate()+i);
      var chip=document.createElement("div");
      chip.className="cal-day-chip"+(i===0?" today":"");
      chip.innerHTML='<div class="day-name">'+days[d.getDay()]+'</div><div class="day-num">'+d.getDate()+'</div>';
      (function(dd){
        chip.onclick=function(){
          navBtns.forEach(function(b){ b.classList.toggle("active",b.dataset.tab==="calendar"); });
          document.querySelectorAll(".tab-content").forEach(function(t){ t.classList.remove("active"); t.classList.add("hidden"); });
          var ct=document.getElementById("tab-calendar"); ct.classList.remove("hidden"); ct.classList.add("active");
          selectedCalDate=dd; renderCalendar();
        };
      })(d);
      strip.appendChild(chip);
    }
  }

  // ─── TASK STATUS ─────────────────────────────────────────────────────────────
  function getStatus(task){
    if(task.done) return "done";
    // FIX: always use task.timeMin (stored as total minutes) — never re-parse task.time string
    if(task.timeMin==null) return "incoming";
    var now=nowMin();
    if(task.timeMin <= now-5)  return "missed";
    if(task.timeMin <= now+30) return "due";
    return "incoming";
  }

  // ─── RENDER TASKS ────────────────────────────────────────────────────────────
  function renderTasks(){
    var lists={incoming:[],due:[],missed:[],done:[]};
    tasks.forEach(function(t){ lists[getStatus(t)].push(t); });
    renderList("list-incoming","empty-incoming",lists.incoming,"t-style-incoming");
    renderList("list-due","empty-due",lists.due,"t-style-due");
    renderList("list-missed","empty-missed",lists.missed,"t-style-missed");
    renderList("list-done","empty-done",lists.done,"t-style-done");
    renderProgress();
  }

  function renderList(listId, emptyId, arr, style){
    var list=document.getElementById(listId);
    var empty=document.getElementById(emptyId);
    list.innerHTML="";
    if(arr.length===0){ empty.style.display="block"; return; }
    empty.style.display="none";
    arr.forEach(function(task){
      var item=document.createElement("div");
      item.className="task-item "+style;
      var pClass=["p1","p2","p3"][(task.priority||1)-1];
      item.innerHTML=
        '<button class="task-check-btn'+(task.done?" checked":"")+'">'+
          (task.done?"✓":"")+'</button>'+
        '<div class="task-info">'+
          '<div class="task-name'+(task.done?" strikethrough":"")+'">'+task.name+'</div>'+
          '<div class="task-meta">'+
            '<span class="task-priority-dot '+pClass+'"></span>'+
            '<span class="task-time-badge">'+(task.timeDisplay||"No time set")+" · P"+(task.priority||1)+'</span>'+
          '</div>'+
        '</div>'+
        '<div class="task-actions">'+
          '<button class="task-timer-btn" title="Load into timer">⏱️</button>'+
          '<button class="task-del-btn" title="Delete">🗑️</button>'+
        '</div>';
      item.querySelector(".task-check-btn").onclick=function(){
        var t=tasks.find(function(x){ return x.id===task.id; });
        if(t){ t.done=!t.done; save(); renderTasks(); }
      };
      item.querySelector(".task-timer-btn").onclick=function(){ loadTaskTimer(task); };
      item.querySelector(".task-del-btn").onclick=function(){
        if(confirm('Delete "'+task.name+'"?')){
          tasks=tasks.filter(function(x){ return x.id!==task.id; });
          save(); renderTasks();
        }
      };
      list.appendChild(item);
    });
  }

  // ─── PROGRESS ────────────────────────────────────────────────────────────────
  function renderProgress(){
    var total=tasks.length, done=tasks.filter(function(t){ return t.done; }).length;
    var pct=total===0?0:Math.round(done/total*100);
    document.getElementById("progress-pct").textContent=pct+"%";
    document.getElementById("progress-fill").style.width=pct+"%";
    document.getElementById("progress-sub").textContent=done+" of "+total+" tasks complete";
  }

  // ─── ADD TASK ────────────────────────────────────────────────────────────────
  document.getElementById("open-add-task").onclick=function(){
    document.getElementById("add-task-form").classList.toggle("hidden");
  };
  document.getElementById("cancel-task-btn").onclick=function(){
    document.getElementById("add-task-form").classList.add("hidden");
  };
  document.getElementById("save-task-btn").onclick=function(){
    var name=document.getElementById("task-name-input").value.trim();
    if(!name){ alert("Please enter a task name."); return; }
    var th=document.getElementById("task-hour").value.trim();
    var tm2=document.getElementById("task-min").value.trim();
    var tampm=document.getElementById("task-ampm").value;

    // FIX: store timeMin as a plain number (total minutes since midnight)
    // This is what the alarm checker will compare against nowMin()
    var timeMin = th ? ampmToMin(th, tm2||"0", tampm) : null;
    var timeDisplay = th ? ampmDisplay(th, tm2||"0", tampm) : "No time set";

    tasks.push({
      id: Date.now(),
      name: name,
      timeMin: timeMin,           // ← single source of truth for alarm comparisons
      timeDisplay: timeDisplay,   // ← for display only
      priority: parseInt(document.getElementById("task-priority-input").value),
      done: false,
      date: todayStr()
    });
    save(); renderTasks();
    document.getElementById("task-name-input").value="";
    document.getElementById("task-hour").value="";
    document.getElementById("task-min").value="";
    document.getElementById("add-task-form").classList.add("hidden");
  };

  // ─── TIMER ───────────────────────────────────────────────────────────────────
  var CIRC=251.2;

  function loadTaskTimer(task){
    activeTimerTask=task;
    document.getElementById("timer-task-name").textContent=task.name;
    document.getElementById("timer-priority").textContent="Priority "+(task.priority||1);
    // Auto-set countdown to minutes remaining until task time
    if(task.timeMin!=null){
      var diff=task.timeMin - nowMin();
      if(diff>0) setTimer(diff);
    }
    // Scroll to timer
    document.getElementById("tab-home").scrollTo({top:0,behavior:"smooth"});
  }

  function setTimer(mins){
    stopTimer();
    timerTotal=mins*60;
    timerRemaining=timerTotal;
    updateTimerUI();
  }
  function startTimer(){
    if(timerRemaining<=0||timerRunning) return;
    timerRunning=true;
    timerInterval=setInterval(function(){
      timerRemaining--;
      updateTimerUI();
      if(timerRemaining===1800) triggerAlarm("30min");
      if(timerRemaining===300)  triggerAlarm("5min");
      if(timerRemaining===0){ triggerAlarm("now"); stopTimer(); }
    },1000);
  }
  function stopTimer(){ clearInterval(timerInterval); timerRunning=false; }
  function resetTimer(){ stopTimer(); timerRemaining=timerTotal; updateTimerUI(); }
  function updateTimerUI(){
    var m=Math.floor(timerRemaining/60), s=timerRemaining%60;
    document.getElementById("timer-display").textContent=pad(m)+":"+pad(s);
    var frac=timerTotal>0?timerRemaining/timerTotal:1;
    document.getElementById("timer-circle").style.strokeDashoffset=CIRC*(1-frac);
    document.getElementById("timer-circle").style.stroke=
      frac<.25?"var(--red)":frac<.5?"var(--yellow)":"var(--accent)";
  }

  document.getElementById("timer-start").onclick=startTimer;
  document.getElementById("timer-pause").onclick=stopTimer;
  document.getElementById("timer-reset").onclick=resetTimer;
  document.getElementById("timer-set-btn").onclick=function(){
    var m=parseInt(document.getElementById("timer-minutes").value);
    if(!m||m<1){ alert("Enter a valid number of minutes."); return; }
    setTimer(m);
    document.getElementById("timer-minutes").value="";
  };

  // ─── ALARM CHECKER (runs every 10 seconds for accuracy) ──────────────────────
  // FIX: was 60000ms → now 10000ms, and compares task.timeMin directly (not re-parsed)
  function startAlarmChecker(){
    // Run immediately on start
    checkAlarms();
    alarmCheckInterval=setInterval(checkAlarms, 10000); // every 10 seconds
  }
  function stopAlarmChecker(){ clearInterval(alarmCheckInterval); }

  function checkAlarms(){
    var now=nowMin();
    tasks.forEach(function(task){
      if(task.done || task.timeMin==null) return;
      var tm=task.timeMin;

      // Keys to prevent double-firing the same alarm
      var k30=task.id+"_30";
      var k5=task.id+"_5";
      var kn=task.id+"_now";
      var todayKey=todayStr();

      // 30-min warning: fire when within 28–31 min window (catches 10-second polling gaps)
      var diff=tm-now;
      if(diff>=28 && diff<=31 && !firedAlarms[todayKey+k30]){
        firedAlarms[todayKey+k30]=true;
        activeTimerTask=task;
        triggerAlarm("30min");
      }
      // 5-min warning: fire within 4–6 min window
      if(diff>=4 && diff<=6 && !firedAlarms[todayKey+k5]){
        firedAlarms[todayKey+k5]=true;
        activeTimerTask=task;
        triggerAlarm("5min");
      }
      // Now: fire within -1 to +1 min window
      if(diff>=-1 && diff<=1 && !firedAlarms[todayKey+kn]){
        firedAlarms[todayKey+kn]=true;
        activeTimerTask=task;
        triggerAlarm("now");
      }
    });
  }

  // ─── ALARM TRIGGER ───────────────────────────────────────────────────────────
  function triggerAlarm(stage){
    var cfg={
      "30min":{icon:"🟡",title:"30 Minute Warning!",msg:"Task starts in 30 minutes",el:"alarm-30",start:false},
      "5min": {icon:"🟠",title:"5 Minute Warning!", msg:"Task starts in 5 minutes",el:"alarm-5",start:false},
      "now":  {icon:"🚨",title:"Time Is Now!",      msg:"Start your task RIGHT NOW!",el:"alarm-now",start:true}
    }[stage];
    if(!cfg) return;

    document.getElementById("alarm-icon").textContent=cfg.icon;
    document.getElementById("alarm-title").textContent=cfg.title;
    document.getElementById("alarm-msg").textContent=cfg.msg;
    document.getElementById("alarm-task-name").textContent=activeTimerTask?activeTimerTask.name:"";
    document.getElementById(cfg.el).classList.add("firing");
    var sb=document.getElementById("alarm-start-task");
    cfg.start ? sb.classList.remove("hidden") : sb.classList.add("hidden");
    document.getElementById("alarm-overlay").classList.remove("hidden");
    startRinging(stage);
  }

  // ─── RINGING LOOP ────────────────────────────────────────────────────────────
  // Plays the chosen ringtone every 4 seconds for up to 2 minutes,
  // then silences itself. Dismiss / Snooze / Start Task all call stopRinging() first.
  function startRinging(stage){
    stopRinging();
    playRingtone(stage);
    ringLoopInterval = setInterval(function(){ playRingtone(stage); }, 4000);
    ringLoopTimeout  = setTimeout(stopRinging, 120000); // auto-stop after 2 min
  }
  function stopRinging(){
    clearInterval(ringLoopInterval);
    clearTimeout(ringLoopTimeout);
    ringLoopInterval = null;
    ringLoopTimeout  = null;
  }

  document.getElementById("alarm-snooze").onclick=function(){
    stopRinging();
    document.getElementById("alarm-overlay").classList.add("hidden");
    document.querySelectorAll(".alarm-stage").forEach(function(e){ e.classList.remove("firing"); });
    // Snooze 5 mins: clear the "now" fired key so it can re-fire after delay
    if(activeTimerTask){
      var todayKey=todayStr();
      delete firedAlarms[todayKey+activeTimerTask.id+"_now"];
    }
    setTimeout(function(){
      if(activeTimerTask) triggerAlarm("now");
    }, 300000);
  };
  document.getElementById("alarm-dismiss").onclick=function(){
    stopRinging();
    document.getElementById("alarm-overlay").classList.add("hidden");
    document.querySelectorAll(".alarm-stage").forEach(function(e){ e.classList.remove("firing"); });
  };
  document.getElementById("alarm-start-task").onclick=function(){
    stopRinging();
    document.getElementById("alarm-overlay").classList.add("hidden");
    document.querySelectorAll(".alarm-stage").forEach(function(e){ e.classList.remove("firing"); });
    if(activeTimerTask){
      var t=tasks.find(function(x){ return x.id===activeTimerTask.id; });
      if(t){ t.done=true; save(); renderTasks(); }
    }
  };

  // ─── FULL CALENDAR ───────────────────────────────────────────────────────────
  function renderCalendar(){
    var y=calendarDate.getFullYear(), m=calendarDate.getMonth();
    var months=["January","February","March","April","May","June","July","August","September","October","November","December"];
    document.getElementById("cal-month-title").textContent=months[m]+" "+y;
    var grid=document.getElementById("cal-grid"); grid.innerHTML="";
    var first=new Date(y,m,1).getDay(), days=new Date(y,m+1,0).getDate(), today=new Date();
    for(var i=0;i<first;i++){ var e=document.createElement("div"); e.className="cal-cell empty"; grid.appendChild(e); }
    for(var d=1;d<=days;d++){
      var cell=document.createElement("div");
      var ds=y+"-"+pad(m+1)+"-"+pad(d);
      var isToday=(today.getFullYear()===y&&today.getMonth()===m&&today.getDate()===d);
      var isSel=selectedCalDate&&selectedCalDate.getFullYear()===y&&selectedCalDate.getMonth()===m&&selectedCalDate.getDate()===d;
      var hasEvt=events[ds]&&events[ds].length>0;
      cell.className="cal-cell"+(isToday?" today":"")+(isSel?" selected":"")+(hasEvt?" has-event":"");
      cell.textContent=d;
      (function(dd,dstr){
        cell.onclick=function(){ selectedCalDate=dd; renderCalendar(); renderEventsList(dstr); };
      })(new Date(y,m,d),ds);
      grid.appendChild(cell);
    }
    var selDs=selectedCalDate
      ? selectedCalDate.getFullYear()+"-"+pad(selectedCalDate.getMonth()+1)+"-"+pad(selectedCalDate.getDate())
      : todayStr();
    renderEventsList(selDs);
  }
  document.getElementById("cal-prev").onclick=function(){ calendarDate.setMonth(calendarDate.getMonth()-1); renderCalendar(); };
  document.getElementById("cal-next").onclick=function(){ calendarDate.setMonth(calendarDate.getMonth()+1); renderCalendar(); };

  function renderEventsList(ds){
    document.getElementById("selected-date-label").textContent="Events — "+ds;
    var list=document.getElementById("events-list"), empty=document.getElementById("empty-events");
    var evts=events[ds]||[]; list.innerHTML="";
    if(evts.length===0){ empty.style.display="block"; return; }
    empty.style.display="none";
    evts.forEach(function(ev,idx){
      var item=document.createElement("div"); item.className="event-item";
      item.innerHTML='<div class="event-time">'+(ev.timeDisplay||"--:--")+'</div>'+
        '<div class="event-info"><div class="event-title">'+ev.title+'</div>'+
        (ev.location?'<div class="event-location">📍 '+ev.location+'</div>':'')+
        '</div><button class="event-del">🗑️</button>';
      item.querySelector(".event-del").onclick=function(){
        events[ds].splice(idx,1); save(); renderEventsList(ds); renderCalendar();
      };
      list.appendChild(item);
    });
  }
  document.getElementById("open-add-event").onclick=function(){ document.getElementById("add-event-form").classList.toggle("hidden"); };
  document.getElementById("cancel-event-btn").onclick=function(){ document.getElementById("add-event-form").classList.add("hidden"); };
  document.getElementById("save-event-btn").onclick=function(){
    var title=document.getElementById("event-title-input").value.trim();
    if(!title){ alert("Enter event title."); return; }
    var eh=document.getElementById("event-hour").value;
    var em=document.getElementById("event-min").value;
    var eampm=document.getElementById("event-ampm").value;
    var etimeMin=eh?ampmToMin(eh,em||"0",eampm):null;
    var etimeDisplay=eh?ampmDisplay(eh,em||"0",eampm):"--:--";
    var ds=selectedCalDate
      ? selectedCalDate.getFullYear()+"-"+pad(selectedCalDate.getMonth()+1)+"-"+pad(selectedCalDate.getDate())
      : todayStr();
    if(!events[ds]) events[ds]=[];
    events[ds].push({title:title,timeDisplay:etimeDisplay,timeMin:etimeMin,location:document.getElementById("event-location-input").value.trim()});
    events[ds].sort(function(a,b){ return (a.timeMin||0)-(b.timeMin||0); });
    save();
    document.getElementById("event-title-input").value="";
    document.getElementById("event-hour").value="";
    document.getElementById("event-min").value="";
    document.getElementById("event-location-input").value="";
    document.getElementById("add-event-form").classList.add("hidden");
    renderCalendar(); renderEventsList(ds);
  };

  // ─── SCHEDULE ────────────────────────────────────────────────────────────────
  function renderSchedule(){
    var d=new Date();
    document.getElementById("schedule-date").textContent=
      d.toLocaleDateString("en-US",{weekday:"long",year:"numeric",month:"long",day:"numeric"});
    renderPeriod("morning","timeline-morning","empty-morning");
    renderPeriod("afternoon","timeline-afternoon","empty-afternoon");
    renderPeriod("evening","timeline-evening","empty-evening");
  }
  function renderPeriod(period, listId, emptyId){
    var list=document.getElementById(listId), empty=document.getElementById(emptyId);
    var items=scheduleBlocks
      .filter(function(b){ return b.period===period; })
      .sort(function(a,b){ return (a.timeMin||0)-(b.timeMin||0); });
    list.innerHTML="";
    if(items.length===0){ empty.style.display="block"; return; }
    empty.style.display="none";
    items.forEach(function(block){
      var el=document.createElement("div"); el.className="sched-block";
      el.innerHTML=
        '<div class="sched-time">'+(block.timeDisplay||"--:--")+'</div>'+
        '<div class="sched-line"><div class="sched-dot"></div><div class="sched-vline"></div></div>'+
        '<div class="sched-card"><div class="sched-card-title">'+block.title+'</div>'+
        '<div class="sched-card-dur">'+(block.duration?block.duration+" mins":"")+'</div></div>'+
        '<button class="sched-del">🗑️</button>';
      el.querySelector(".sched-del").onclick=function(){
        scheduleBlocks=scheduleBlocks.filter(function(b){
          return !(b.period===period && b.title===block.title && b.timeMin===block.timeMin);
        });
        save(); renderSchedule();
      };
      list.appendChild(el);
    });
  }
  document.getElementById("open-add-schedule").onclick=function(){ document.getElementById("add-schedule-form").classList.toggle("hidden"); };
  document.getElementById("cancel-sched-btn").onclick=function(){ document.getElementById("add-schedule-form").classList.add("hidden"); };
  document.getElementById("save-sched-btn").onclick=function(){
    var title=document.getElementById("sched-title-input").value.trim();
    if(!title){ alert("Enter activity name."); return; }
    var sh=document.getElementById("sched-hour").value;
    var sm=document.getElementById("sched-min").value;
    var sampm=document.getElementById("sched-ampm").value;
    var stimeMin=sh?ampmToMin(sh,sm||"0",sampm):null;
    var stimeDisplay=sh?ampmDisplay(sh,sm||"0",sampm):"--:--";
    scheduleBlocks.push({
      title:title,
      timeDisplay:stimeDisplay,
      timeMin:stimeMin,
      duration:document.getElementById("sched-duration-input").value,
      period:document.getElementById("sched-period-input").value
    });
    save();
    document.getElementById("sched-title-input").value="";
    document.getElementById("sched-hour").value="";
    document.getElementById("sched-min").value="";
    document.getElementById("sched-duration-input").value="";
    document.getElementById("add-schedule-form").classList.add("hidden");
    renderSchedule();
  };

  // ─── PROFILE ─────────────────────────────────────────────────────────────────
  function renderProfile(){
    if(!user) return;
    document.getElementById("profile-avatar-big").textContent=initials(user.name);
    document.getElementById("profile-name-big").textContent=user.name;
    document.getElementById("profile-email-big").textContent=user.email;
    var done=tasks.filter(function(t){ return t.done; }).length;
    var missed=tasks.filter(function(t){ return getStatus(t)==="missed"; }).length;
    document.getElementById("stat-total").textContent=done;
    document.getElementById("stat-streak").textContent=(parseInt(localStorage.getItem("tm_streak")||"0"))+"🔥";
    document.getElementById("stat-missed").textContent=missed;
    var pct=tasks.length===0?0:Math.round(done/tasks.length*100);
    document.getElementById("overall-pct").textContent=pct+"%";
    document.getElementById("overall-fill").style.width=pct+"%";
    document.getElementById("overall-msg").textContent=
      pct>=71?"🟢 Excellent — Keep it up!":pct>=41?"🟡 Doing okay — push harder!":"🔴 Keep going — you can do it!";
    var row=document.getElementById("streak-row"), days=["M","T","W","T","F","S","S"], today=new Date().getDay();
    row.innerHTML="";
    days.forEach(function(d,i){
      var chip=document.createElement("div");
      var ri=(i+1)%7;
      chip.className="streak-chip"+(ri===today?" today":i<(today===0?6:today-1)?" done":"");
      chip.textContent=d; row.appendChild(chip);
    });

    // ── Ringtone picker ──
    renderRingtonePicker();
  }

  function renderRingtonePicker(){
    var existing=document.getElementById("ringtone-section");
    if(existing) existing.remove();

    var section=document.createElement("div");
    section.id="ringtone-section";
    section.style.cssText="background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:16px;margin-bottom:16px;";

    var title=document.createElement("div");
    title.style.cssText="font-family:'Syne',sans-serif;font-size:0.85rem;font-weight:700;color:var(--text2);text-transform:uppercase;letter-spacing:.5px;margin-bottom:12px;";
    title.textContent="🔔 Alarm Ringtone";
    section.appendChild(title);

    Object.keys(RINGTONES).forEach(function(name){
      var row=document.createElement("div");
      row.style.cssText="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border-radius:10px;margin-bottom:6px;cursor:pointer;border:2px solid "+(selectedRingtone===name?"var(--accent)":"var(--border)")+";background:"+(selectedRingtone===name?"var(--surface2)":"transparent")+";transition:all .2s;";

      var label=document.createElement("span");
      label.style.cssText="font-size:.88rem;font-weight:"+(selectedRingtone===name?"700":"500")+";color:"+(selectedRingtone===name?"var(--accent)":"var(--text)")+";";
      label.textContent=(selectedRingtone===name?"✓ ":"")+name;

      var previewBtn=document.createElement("button");
      previewBtn.textContent="▶️ Preview";
      previewBtn.style.cssText="background:var(--surface2);border:1px solid var(--border);border-radius:8px;padding:5px 10px;font-size:.72rem;font-weight:600;color:var(--text2);cursor:pointer;";
      previewBtn.onclick=function(ev){
        ev.stopPropagation();
        selectedRingtone=name;
        localStorage.setItem("tm_ringtone",name);
        playRingtone("now");
        renderRingtonePicker();
      };

      row.appendChild(label);
      row.appendChild(previewBtn);
      row.onclick=function(){
        selectedRingtone=name;
        localStorage.setItem("tm_ringtone",name);
        renderRingtonePicker();
      };
      section.appendChild(row);
    });

    // Insert before the clear button
    var clearBtn=document.getElementById("clear-data-btn");
    clearBtn.parentNode.insertBefore(section, clearBtn);
  }

  document.getElementById("clear-data-btn").onclick=function(){
    if(confirm("Delete ALL tasks, events and schedule?")){
      tasks=[]; events={}; scheduleBlocks=[]; save(); renderAll(); renderProfile();
    }
  };

  // ─── INIT ────────────────────────────────────────────────────────────────────
  if(user) renderAll();

})();