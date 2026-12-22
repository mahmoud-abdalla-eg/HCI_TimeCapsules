import {createContext, useCallback, useContext, useEffect, useState} from 'react';
import {Link, Navigate, NavLink, Outlet, useMatch, useNavigate} from 'react-router-dom';

export async function api(path, options = {}) {
  const {body, ...rest} = options;
  const isForm = body instanceof FormData;
  const response = await fetch('/api' + path, {
    ...rest,
    ...(body === undefined ? {} : {
      body: isForm ? body : JSON.stringify(body),
      headers: isForm ? {} : {'Content-Type': 'application/json'},
    }),
  });
  if (response.status === 204) return;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw Object.assign(new Error(data?.error || 'Could not connect to TimeCapsules. Try again.'), {status: response.status});
  }
  return data;
}

export function post(path, body) {
  return api(path, {method: 'POST', body});
}

const Workspace = createContext(null);
export const useWorkspace = () => useContext(Workspace);

export function WorkspaceProvider({children}) {
  const [workspace, setWorkspace] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try {
      const data = await api('/workspace');
      setWorkspace(data);
      setError('');
      return data;
    } catch (problem) {
      if (problem.status === 401) {
        setWorkspace(null);
        setError('');
        return null;
      }
      setError(problem.message);
      throw problem;
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {refresh().catch(() => {});}, [refresh]);
  async function signOut() {
    await post('/logout');
    setWorkspace(null);
    setError('');
  }
  const name = id => workspace?.people.find(person => person.id === id)?.name || 'Member';
  const organization = id => workspace?.organizations.find(group => group.id === id);
  return <Workspace.Provider value={{workspace, refresh, signOut, loading, error, name, organization}}>{children}</Workspace.Provider>;
}

export function Notice({children}) {
  return children ? <p className="notice" role="alert">{children}</p> : null;
}

export function Header({eyebrow, title, children, action}) {
  return <header className="page-heading">
    <div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1>{title}</h1>{children && <p className="muted">{children}</p>}</div>
    {action}
  </header>;
}

export function Brand() {
  return <Link to="/" className="brand"><span className="brand-mark" aria-hidden="true">✉</span>TimeCapsules</Link>;
}

export function SiteFrame() {
  const {workspace, signOut, loading, error} = useWorkspace();
  const onSignInPage = useMatch('/login');
  const navigate = useNavigate();
  const [signOutError, setSignOutError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  async function leave() {
    setSigningOut(true);
    setSignOutError('');
    try {
      await signOut();
      navigate('/login', {replace: true});
    } catch (problem) {setSignOutError(problem.message);}
    finally {setSigningOut(false);}
  }
  return <>
    <header className="top"><div className="top-inner">
      <Brand />
      {workspace ? <>
        <nav aria-label="Workspace">
          <NavLink to="/books">My books</NavLink>
          <NavLink to="/received">Received</NavLink>
          <NavLink to="/contributions">Contributions</NavLink>
          <NavLink to="/organizations">Organizations</NavLink>
        </nav>
        <div className="account"><span>{workspace.user.name}</span>
          <button type="button" className="text-button" disabled={signingOut} onClick={leave}>
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </> : !loading && !error && !onSignInPage && <Link className="button outline" to="/login">Sign in</Link>}
    </div></header>
    {signOutError && <div className="site-notice"><Notice>{signOutError}</Notice></div>}
    <Outlet />
  </>;
}

export function Shell() {
  const {workspace, refresh, loading, error} = useWorkspace();
  if (loading) return <main className="page"><p role="status">Loading your workspace…</p></main>;
  if (error) return <main className="page"><Notice>{error}</Notice><button onClick={() => refresh().catch(() => {})}>Try again</button></main>;
  if (!workspace) return <Navigate to="/login" replace />;
  return <main className="page"><Outlet /></main>;
}
