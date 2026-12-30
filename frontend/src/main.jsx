import {useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {HashRouter, Link, Navigate, Route, Routes, useNavigate} from 'react-router-dom';
import {api, Header, Notice, post, Shell, SiteFrame, useWorkspace, WorkspaceProvider} from './workspace';
import {Book, ConfirmAction, NewBook, RecentlyDeleted} from './books';
import {Organizations} from './organizations';
import {AlbumLibrary, NewAlbum, PhotoBook} from './albums';
import './styles.css';

function Home() {
  const {workspace, loading, error, refresh} = useWorkspace();
  return <main className="landing">
      <div className="hero">
        <div className="hero-copy">
          <h1>Make a book of memories.</h1>
          <p>Put a weekend away into a photo book, or make a gift with letters and envelopes for someone you care about.</p>
          <div className="row">
            <Link className="button" to="/example-album">See a photo book</Link>
            {!loading && (error
              ? <button className="outline" onClick={() => refresh().catch(() => {})}>Retry connection</button>
              : <Link className="button outline" to={workspace ? '/books' : '/login'}>{workspace ? 'Open my workspace' : 'Try the demo'}</Link>)}
          </div>
        </div>
        <figure className="hero-photo">
          <img className="hero-image" src="/assets/album/pexels-8777857.jpg" alt="Friends laughing beside the water in Lisbon" />
          <figcaption><a href="https://www.pexels.com/photo/happy-friends-on-pier-8777857/" target="_blank" rel="noreferrer">Kampus Production on Pexels</a></figcaption>
        </figure>
      </div>
      <section className="home-steps" aria-label="How it works">
        <div><h2>Collect the photos</h2><p>Give a trip, a night out, or a family gathering one place to live.</p></div>
        <div><h2>Write for later</h2><p>Make a book of letters with friends. Add envelopes for a special moment or a date.</p></div>
        <div><h2>Share the book</h2><p>Send a link to a photo book, or send a letter book to someone’s Received library.</p></div>
      </section>
  </main>;
}

function SignIn() {
  const {workspace, refresh, loading} = useWorkspace();
  const [people, setPeople] = useState([]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  useEffect(() => {
    if (loading || workspace) return;
    const controller = new AbortController();
    api('/demo-accounts', {signal: controller.signal}).then(setPeople).catch(problem => {
      if (problem.name !== 'AbortError') setError(problem.message);
    });
    return () => controller.abort();
  }, [loading, workspace]);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('/login', {email, password});
      await refresh();
      navigate('/books', {replace: true});
    } catch (problem) {setError(problem.message);}
    finally {setBusy(false);}
  }
  if (loading) return <main className="page narrow"><p role="status">Checking your session…</p></main>;
  if (workspace) return <Navigate to="/books" replace />;
  return <main className="page narrow">
    <Header title="Sign in">Pick a demo account to explore a different person’s library.</Header>
    <form className="panel form" onSubmit={submit}>
      <fieldset>
        <legend>Demo accounts</legend>
        <div className="choices">{people.map(person => <button key={person.id} className="outline" type="button"
          aria-pressed={email === person.email} onClick={() => {setEmail(person.email); setPassword('capsule');}}>{person.name}</button>)}</div>
      </fieldset>
      <label>Email<input type="email" value={email} onChange={event => setEmail(event.target.value)} required autoComplete="username" /></label>
      <label>Password<input type="password" value={password} onChange={event => setPassword(event.target.value)} required autoComplete="current-password" /></label>
      <Notice>{error}</Notice>
      <div><button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></div>
    </form>
  </main>;
}

export function BookTile({book, section}) {
  const {workspace, name, organization, refresh} = useWorkspace();
  const recipient = book.recipientId === workspace.user.id;
  const role = book.ownerId === workspace.user.id ? 'Made by you' : 'Invited contributor';
  const activity = book.written > 0
    ? book.written + (book.written === 1 ? ' message written' : ' messages written')
    : book.edited ? 'Edited'
      : book.ownerId !== workspace.user.id ? 'Invited to contribute' : '';
  return <article className="panel book-tile">
    <div className="book-tile-header">
      <div>
        <p className="eyebrow">{organization(book.organizationId)?.name || book.organizationName}</p>
        <h2><Link to={'/book/' + book.id} state={{from: section}}>{book.title}</Link></h2>
      </div>
      {book.ownerId === workspace.user.id && <ConfirmAction itemName={book.title}
        description="The book and its envelopes will be moved to Recently deleted."
        endpoint={'/books/' + book.id} onDone={refresh} />}
    </div>
    <p>{recipient ? 'From ' + name(book.ownerId) : 'For ' + name(book.recipientId)}</p>
    <p className="tile-meta">{book.envelopeCount} {book.envelopeCount === 1 ? 'envelope' : 'envelopes'} · {book.shared ? 'Shared' : 'Draft'}
      {section === 'contributions' && <> · {role}{activity && activity !== 'Invited to contribute' ? ' · ' + activity : ''}</>}</p>
  </article>;
}

const lists = {
  books: ['My books', 'Your envelope books and photo albums.', (book, id) => book.ownerId === id],
  received: ['Received', 'Books people have made for you.', (book, id) => book.recipientId === id && book.shared],
  contributions: ['Contributions', 'Books you’ve made, edited, written in, or been invited to contribute to.',
    (book, id) => book.recipientId !== id && (book.ownerId === id || book.contributors.includes(id)
      || book.written > 0 || book.envelopesCreated > 0 || book.edited || book.contributed)],
};

function Library({section}) {
  const {workspace, refresh} = useWorkspace();
  useEffect(() => {refresh().catch(() => {});}, [section, refresh]);
  const [title, intro, accepts] = lists[section];
  const books = workspace.books.filter(book => accepts(book, workspace.user.id));
  const entries = books.length
    ? books.map(book => <BookTile key={book.id} book={book} section={section} />)
    : <p className="panel muted">No books here yet.</p>;
  if (section === 'books') return <>
    <Header title={title} action={<Link className="button outline" to="/trash">Recently deleted</Link>}>{intro}</Header>
    <div className="library-shelves">
      <section>
        <div className="library-subheading"><h2>Envelope books</h2>
          <Link className="button outline" to="/new-book">New envelope book</Link>
        </div>
        <div className="library-stack">{entries}</div>
      </section>
      <AlbumLibrary />
    </div>
  </>;
  return <>
    <Header title={title} action={section === 'contributions' && <Link className="button outline" to="/trash">Recently deleted</Link>}>{intro}</Header>
    <div className="card-grid">{entries}</div>
  </>;
}

createRoot(document.getElementById('root')).render(
  <HashRouter><WorkspaceProvider><Routes>
    <Route path="/shared-album/:code" element={<PhotoBook mode="shared" />} />
    <Route element={<SiteFrame />}>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<SignIn />} />
      <Route path="/example-album" element={<PhotoBook mode="example" />} />
      <Route element={<Shell />}>
        {Object.keys(lists).map(key => <Route key={key} path={'/' + key} element={<Library section={key} />} />)}
        <Route path="/organizations" element={<Organizations />} />
        <Route path="/trash" element={<RecentlyDeleted />} />
        <Route path="/new-book" element={<NewBook />} />
        <Route path="/book/:id" element={<Book />} />
        <Route path="/new-album" element={<NewAlbum />} />
        <Route path="/album/:id" element={<PhotoBook />} />
      </Route>
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes></WorkspaceProvider></HashRouter>,
);
