import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '../api';
import { useAuth } from '../auth';
import { ErrorBox } from '../components/ui';

export function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ login: '', password: '' });
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await login(form.login, form.password);
      navigate('/');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <form className="card narrow form" onSubmit={submit}>
      <h2>Prisijungimas</h2>
      <label>
        Slapyvardis arba el. paštas
        <input value={form.login} onChange={(e) => setForm({ ...form, login: e.target.value })} autoFocus />
      </label>
      <label>
        Slaptažodis
        <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
      </label>
      <ErrorBox message={error} />
      <button type="submit">Prisijungti</button>
      <p className="muted small">
        Neturite paskyros? <Link to="/register">Registruokitės</Link>
      </p>
    </form>
  );
}

export function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: '', email: '', password: '', firstName: '', lastName: '', birthYear: 2000 });
  const [error, setError] = useState('');
  const [details, setDetails] = useState<{ path: string; message: string }[]>([]);
  const set = (k: string, v: string | number) => setForm({ ...form, [k]: v });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await register({ ...form, birthYear: Number(form.birthYear) });
      navigate('/me');
    } catch (err) {
      setError((err as Error).message);
      setDetails(err instanceof ApiError && Array.isArray(err.details) ? (err.details as { path: string; message: string }[]) : []);
    }
  };

  return (
    <form className="card narrow form" onSubmit={submit}>
      <h2>Registracija</h2>
      <div className="row">
        <label>
          Vardas
          <input value={form.firstName} onChange={(e) => set('firstName', e.target.value)} />
        </label>
        <label>
          Pavardė
          <input value={form.lastName} onChange={(e) => set('lastName', e.target.value)} />
        </label>
      </div>
      <label>
        Slapyvardis
        <input value={form.username} onChange={(e) => set('username', e.target.value)} />
      </label>
      <label>
        El. paštas
        <input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} />
      </label>
      <div className="row">
        <label>
          Gimimo metai
          <input type="number" value={form.birthYear} onChange={(e) => set('birthYear', e.target.value)} />
        </label>
        <label>
          Slaptažodis
          <input type="password" value={form.password} onChange={(e) => set('password', e.target.value)} />
        </label>
      </div>
      <ErrorBox message={error} />
      {details.map((d) => (
        <p key={d.path} className="error small">
          {d.path}: {d.message}
        </p>
      ))}
      <button type="submit">Sukurti paskyrą</button>
    </form>
  );
}
