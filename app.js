// === Config ===
const DJ_PIN = '1234'; // <- change this
const STORAGE_KEY = 'djRequests_v38';
const REQUEST_LIMIT = 100;

// === State ===
let requests = loadRequests();
let djMode = false;
const DEVICE_ID = getDeviceId();
let activeFilters = new Set(); // statuses
let sortMode = ''; // '', 'likes', 'time'

// === Elements ===
const el = (id) => document.getElementById(id);
const artist = el('artist');
const title = el('title');
const requester = el('requester');
const validation = el('validation');
const listAll = el('listAll');
const pin = el('pin');
const toggleDJ = el('toggleDJ');
const showQR = el('showQR');
const shareBtn = el('shareBtn');
const qrPanel = el('qrPanel');
const closeQR = el('closeQR');
const pageUrl = el('pageUrl');
const qrimg = el('qrimg');
const copyLink = el('copyLink');
const openSelfLink = el('openSelfLink');
const toastBox = el('toast');
const sortSelect = el('sortSelect');

// Filter buttons with counts
const btnCount = {
  pending: document.getElementById('btnCountPending'),
  approved: document.getElementById('btnCountApproved'),
  played: document.getElementById('btnCountPlayed'),
  rejected: document.getElementById('btnCountRejected'),
};

const artistResults = document.getElementById('artistResults');
const titleResults = document.getElementById('titleResults');

// === Utilities ===
function toast(msg){ toastBox.textContent = msg; toastBox.classList.add('show'); setTimeout(()=>toastBox.classList.remove('show'), 2200); }
function saveRequests(){ localStorage.setItem(STORAGE_KEY, JSON.stringify(requests)); }
function loadRequests(){ try{ return JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; }catch{ return []; } }
function nowISO(){ return new Date().toISOString(); }
function normalize(s){ return (s||'').trim(); }
function id(){ return Math.random().toString(36).slice(2,9); }
function getDeviceId(){ const k='device_id'; let v = localStorage.getItem(k); if(!v){ v = 'dev_'+id(); localStorage.setItem(k, v); } return v; }
function keyForSong(a,t){ return `${a}`.toLowerCase().trim() + '|' + `${t}`.toLowerCase().trim(); }
function timeKey(r){ return r.playedAt || r.createdAt; } // used for time sort

// === Search helpers ===
async function itunesSearch({ q, attribute = '', limit = 6 }){
  const params = new URLSearchParams({ term: q, entity: 'song', limit: String(limit), media: 'music' });
  if(attribute) params.set('attribute', attribute);
  const res = await fetch(`https://itunes.apple.com/search?${params.toString()}`);
  if(!res.ok) throw new Error('Search failed');
  const data = await res.json();
  return data.results.map(r => ({ artist: r.artistName, title: r.trackName, album: r.collectionName, cover: r.artworkUrl100?.replace('100x100bb','200x200bb'), preview: r.previewUrl, storeUrl: r.trackViewUrl }));
}
async function searchArtists(name){ let items = await itunesSearch({ q: name, attribute: 'artistTerm', limit: 6 }); if(!items.length) items = await itunesSearch({ q: name, attribute: '', limit: 6 }); return items; }
async function searchTracks(track){ let items = await itunesSearch({ q: track, attribute: 'songTerm', limit: 6 }); if(!items.length) items = await itunesSearch({ q: track, attribute: '', limit: 6 }); return items; }

// === Suggestions ===
function renderSuggestions(container, items){
  container.innerHTML = '';
  if(!items.length){ container.classList.add('hidden'); return; }
  items.forEach(it=>{
    const div = document.createElement('div');
    div.className = 'result';
    div.innerHTML = `
      <img class="cover" src="${it.cover||''}" alt=""/>
      <div style="flex:1">
        <div class="title">${it.title}</div>
        <div class="small">${it.artist}${it.album?` • <span class='muted'>${it.album}</span>`:''}</div>
      </div>
      <div class="right">
        ${it.preview?'<audio controls src="'+it.preview+'" style="height:32px; width:160px"></audio>':''}
        <button class="request-btn btn-sm">Request</button>
      </div>
    `;
    function selectThis(){
      [artistResults, titleResults].forEach(c => c.querySelectorAll('.selected-result').forEach(r=>r.classList.remove('selected-result')));
      div.classList.add('selected-result');
      artist.value = it.artist; title.value = it.title;
    }
    div.addEventListener('click', (e)=>{ if(e.target.tagName.toLowerCase() === 'audio') return; selectThis(); });
    div.querySelector('.request-btn').addEventListener('click', (e)=>{ e.stopPropagation(); selectThis(); createRequest(it.artist, it.title); });
    container.appendChild(div);
  });
  container.classList.remove('hidden');
}

// === Create Request ===
function createRequest(a, t){
  const total = requests.length;
  if(total >= REQUEST_LIMIT){ toast('Request limit reached (100). Please wait.'); return; }

  const artistName = normalize(a ?? artist.value);
  const titleName = normalize(t ?? title.value);
  if(!artistName || !titleName){ toast('Pick a suggestion or fill artist & song'); return; }

  const songKey = keyForSong(artistName, titleName);
  const dup = requests.some(r => (r.status==='pending' || r.status==='approved') && keyForSong(r.artist, r.title) === songKey);
  if(dup){ toast('This song is already requested (pending/approved).'); return; }

  const req = { id:id(), artist:artistName, title:titleName, requester:normalize(requester.value), status:'pending', createdAt:nowISO(), votes:0, voters:[] };
  requests.push(req); saveRequests();
  artist.value=''; title.value=''; [artistResults, titleResults].forEach(c => c.classList.add('hidden'));
  toast('Request submitted!'); renderAll();
}

// Enter submits
['artist','title'].forEach(id_=>{
  document.getElementById(id_).addEventListener('keydown', (e)=>{
    if(e.key==='Enter'){ e.preventDefault(); createRequest(); }
  });
});

// === Rendering ===
function countByStatus(){
  const counts = {pending:0, approved:0, played:0, rejected:0};
  for(const r of requests){ if(counts[r.status]!==undefined) counts[r.status]++; }
  return counts;
}

function filteredAndSorted(){
  let items = requests.slice();
  if(activeFilters.size>0){
    items = items.filter(r => activeFilters.has(r.status));
  }
  if(sortMode === 'likes'){
    items.sort((a,b)=> (b.votes||0) - (a.votes||0) || new Date(timeKey(a)) - new Date(timeKey(b)));
  } else if (sortMode === 'time'){
    items.sort((a,b)=> new Date(timeKey(a)) - new Date(timeKey(b)));
  }
  return items;
}

function renderAll(){
  const c = countByStatus();
  btnCount.pending.textContent = c.pending;
  btnCount.approved.textContent = c.approved;
  btnCount.played.textContent = c.played;
  btnCount.rejected.textContent = c.rejected;

  listAll.innerHTML='';
  const items = filteredAndSorted();
  for(const req of items){
    listAll.appendChild(renderItem(req));
  }
}

function renderItem(req){
  const item = document.createElement('div');
  item.className = 'item'; item.classList.add(`is-${req.status}`);
  const left = document.createElement('div'); left.style.flex='1';
  left.innerHTML = `
    <div style="font-weight:700;font-size:16px">${req.title} <span class="muted">by</span> ${req.artist}</div>
    <div class="meta">
      ${req.requester?`<span class="badge">🙋 ${req.requester}</span>`:''}
      <span class="badge">⏱ ${new Date(timeKey(req)).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</span>
      <span class="status ${req.status}">${req.status.toUpperCase()}</span>
      <span class="vote"><button class="voteBtn">👍</button><span class="count">${req.votes||0}</span></span>
    </div>
  `;
  const right = document.createElement('div'); right.className='actions';

  const copyBtn = document.createElement('button'); copyBtn.className='ghost btn-sm'; copyBtn.textContent='Copy "Artist – Song"';
  copyBtn.addEventListener('click',()=>{ navigator.clipboard.writeText(`${req.artist} - ${req.title}`); toast('Copied'); });
  right.appendChild(copyBtn);

  if(djMode){
    if(req.status==='pending'){
      const approve = document.createElement('button'); approve.className='secondary btn-sm'; approve.textContent='Approve';
      const reject = document.createElement('button'); reject.className='ghost btn-sm'; reject.textContent='Reject';
      approve.addEventListener('click',()=>{ setStatus(req.id,'approved'); });
      reject.addEventListener('click',()=>{ setStatus(req.id,'rejected'); });
      right.appendChild(approve); right.appendChild(reject);
    } else if(req.status==='approved'){
      const played = document.createElement('button'); played.className='secondary btn-sm'; played.textContent='Played';
      const reject = document.createElement('button'); reject.className='ghost btn-sm'; reject.textContent='Reject';
      played.addEventListener('click',()=>{ setStatus(req.id,'played'); });
      reject.addEventListener('click',()=>{ setStatus(req.id,'rejected'); });
      right.appendChild(played); right.appendChild(reject);
    } else if(req.status==='rejected'){
      const pending = document.createElement('button'); pending.className='ghost btn-sm'; pending.textContent='Mark Pending';
      pending.addEventListener('click',()=>{ setStatus(req.id,'pending'); });
      right.appendChild(pending);
    } else if(req.status==='played'){
      const pending = document.createElement('button'); pending.className='ghost btn-sm'; pending.textContent='Re-queue';
      pending.addEventListener('click',()=>{ setStatus(req.id,'pending'); });
      right.appendChild(pending);
    }
  }

  left.querySelector('.voteBtn').addEventListener('click',()=>{
    if(!req.voters) req.voters=[];
    if(req.voters.includes(DEVICE_ID)){ toast('You already voted'); return; }
    req.voters.push(DEVICE_ID); req.votes = (req.votes||0)+1; saveRequests(); renderAll();
  });

  item.appendChild(left); item.appendChild(right);
  return item;
}

function setStatus(id, status){
  const idx = requests.findIndex(r=>r.id===id);
  if(idx===-1) return;
  requests[idx].status = status;
  if(status==='played') requests[idx].playedAt = nowISO();
  saveRequests(); renderAll();
}

// Typing -> suggestions
let typeTimer;
function onType(which){
  clearTimeout(typeTimer);
  const q = (which==='artist'?artist.value:title.value).trim();
  const min = which==='artist'?2:1;
  if(q.length<min){ artistResults.classList.add('hidden'); titleResults.classList.add('hidden'); return; }
  typeTimer = setTimeout(async ()=>{
    try{
      const items = which==='artist' ? await searchArtists(q) : await searchTracks(q);
      const target = which==='artist'?artistResults:titleResults;
      renderSuggestions(target, items);
    }catch(e){ /* ignore */ }
  }, 300);
}
artist.addEventListener('input', ()=> onType('artist'));
title.addEventListener('input', ()=> onType('title'));

// DJ mode toggle + body class for dj-only UI
toggleDJ.addEventListener('click',()=>{
  if(djMode){
    djMode=false; toggleDJ.textContent='Enter DJ Mode'; pin.value=''; toast('DJ mode off');
    document.body.classList.remove('dj-mode');
    renderAll(); return;
  }
  if(pin.value===DJ_PIN){
    djMode=true; toggleDJ.textContent='Exit DJ Mode'; toast('DJ mode on');
    document.body.classList.add('dj-mode');
    renderAll();
  }
  else{ toast('Wrong PIN'); }
});

// Filters (multi-select)
document.querySelectorAll('.filter').forEach(btn=>{
  btn.addEventListener('click',()=>{
    const st = btn.dataset.status;
    if(st==='clear'){
      activeFilters.clear();
      document.querySelectorAll('.filter').forEach(b=> b.classList.remove('active'));
    } else {
      btn.classList.toggle('active');
      if(btn.classList.contains('active')) activeFilters.add(st);
      else activeFilters.delete(st);
    }
    renderAll();
  });
});

// Sorting dropdown
sortSelect.addEventListener('change', ()=>{
  sortMode = sortSelect.value; // '', 'likes', 'time'
  renderAll();
});

// QR + share (via image endpoint)
function currentUrl(){ try{ return window.location.href; } catch{ return ''; } }
function buildQR(){
  const url = currentUrl();
  pageUrl.textContent = url;
  openSelfLink.href = url;
  const api = 'https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=' + encodeURIComponent(url);
  qrimg.src = api;
}
showQR.addEventListener('click',()=>{ qrPanel.classList.remove('hidden'); buildQR(); });
closeQR.addEventListener('click',()=> qrPanel.classList.add('hidden'));
shareBtn.addEventListener('click', async ()=>{ const url = currentUrl(); if(navigator.share){ try{ await navigator.share({title:'Song Requests', text:'Open to request a song:', url}); }catch(e){} } else { await navigator.clipboard.writeText(url); toast('Link copied to clipboard'); } });
copyLink.addEventListener('click', async ()=>{ await navigator.clipboard.writeText(currentUrl()); toast('Link copied'); });

// Init
renderAll();