const form = document.getElementById('loginForm');
const msg = document.getElementById('msg');
form.addEventListener('submit', async (e)=>{
  e.preventDefault();
  msg.textContent = '';
  const body = {
    email: document.getElementById('email').value.trim(),
    password: document.getElementById('password').value
  };
  const res = await fetch('/api/auth/login', {
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body: JSON.stringify(body)
  });
  const data = await res.json();
  if(res.ok){
    localStorage.setItem('token', data.token);
    localStorage.setItem('role', data.role);
    localStorage.setItem('name', data.name);
    if(data.role === 'admin'){
      location.href = 'admin.html';
    } else {
      location.href = 'index.html';
    }
  } else {
    msg.textContent = data.error || 'Error al iniciar sesión';
  }
});
