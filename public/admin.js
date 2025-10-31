const token = localStorage.getItem('token');
const role = localStorage.getItem('role');
if(!token || role !== 'admin'){
  alert('Acceso restringido. Inicia sesión como administrador.');
  location.href = 'login.html';
}
document.getElementById('logoutBtn').addEventListener('click', ()=>{
  localStorage.clear();
  location.href='login.html';
});

async function load(){
  const res = await fetch('/api/admin/events', {
    headers: { 'Authorization':'Bearer ' + token }
  });
  const events = await res.json();
  const list = document.getElementById('list');
  list.innerHTML = '';
  events.forEach(ev => {
    const row = document.createElement('div');
    row.className = 'card';
    row.innerHTML = `
      <div class="row" style="justify-content:space-between; align-items:flex-start">
        <div style="flex:1">
          <strong>${ev.Title}</strong> <span class="badge">${ev.IsPublished ? 'Publicado' : 'Borrador'}</span>
          <div class="small">${ev.EventDate} ${ev.StartTime ? '• '+ev.StartTime : ''} – ${ev.Location}</div>
          <div class="small">${ev.Description || ''}</div>
        </div>
        <div class="row">
          <button class="btn btn-ghost" data-act="edit" data-id="${ev.EventId}">Editar</button>
          <button class="btn btn-danger" data-act="del" data-id="${ev.EventId}">Eliminar</button>
        </div>
      </div>
    `;
    list.appendChild(row);
  });

  list.querySelectorAll('button[data-act="del"]').forEach(btn => {
    btn.addEventListener('click', async ()=>{
      if(!confirm('¿Eliminar evento?')) return;
      const id = btn.getAttribute('data-id');
      const res = await fetch('/api/admin/events/' + id, {
        method: 'DELETE',
        headers: { 'Authorization':'Bearer ' + token }
      });
      if(res.ok){ load(); } else { alert('No se pudo eliminar'); }
    });
  });

  list.querySelectorAll('button[data-act="edit"]').forEach(btn => {
    btn.addEventListener('click', async ()=>{
      const id = btn.getAttribute('data-id');
      const title = prompt('Nuevo título (deja vacío para no cambiar)');
      const location = prompt('Nueva ubicación (vacío = no cambiar)');
      const isPublished = confirm('¿Marcar como publicado? (Aceptar = Sí, Cancelar = No)');
      const res = await fetch('/api/admin/events/' + id, {
        method:'PUT',
        headers: {'Authorization':'Bearer ' + token, 'Content-Type':'application/json'},
        body: JSON.stringify({ title: title || null, location: location || null, isPublished })
      });
      if(res.ok){ load(); } else { alert('No se pudo actualizar'); }
    });
  });
}

document.getElementById('newEvent').addEventListener('submit', async (e)=>{
  e.preventDefault();
  const body = {
    title: document.getElementById('title').value.trim(),
    eventDate: document.getElementById('eventDate').value,
    startTime: document.getElementById('startTime').value || null,
    endTime: document.getElementById('endTime').value || null,
    location: document.getElementById('location').value.trim(),
    description: document.getElementById('description').value.trim() || null,
    isPublished: document.getElementById('published').checked
  };
  const res = await fetch('/api/admin/events', {
    method:'POST',
    headers:{'Authorization':'Bearer ' + token, 'Content-Type':'application/json'},
    body: JSON.stringify(body)
  });
  if(res.ok){
    e.target.reset();
    load();
  }else{
    const data = await res.json();
    alert(data.error || 'Error al crear');
  }
});

load();
