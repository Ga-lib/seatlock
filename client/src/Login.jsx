import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from './api.js';
import { useSession } from './main.jsx';

export default function Login() {
  const { setSession } = useSession();
  const navigate = useNavigate();
  const [signup, setSignup] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = Object.fromEntries(new FormData(e.target));
      setSession(await api(`/auth/${signup ? 'signup' : 'login'}`, { method: 'POST', body }));
      navigate('/');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <>
      <h1>{signup ? 'Sign up' : 'Log in'}</h1>
      <form onSubmit={submit}>
        {signup && <label>Name<input name="name" autoComplete="name" maxLength="60" required /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password{signup && ' (8 characters or more)'}
          <input name="password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} minLength={signup ? 8 : 1} maxLength="72" required />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{signup ? 'Sign up' : 'Log in'}</button>
      </form>
      <p><button className="link" onClick={() => { setSignup(!signup); setError(''); }}>{signup ? 'I already have an account' : 'Make a new account'}</button></p>
    </>
  );
}
