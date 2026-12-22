import {useEffect, useState} from 'react';
import {Link, useNavigate, useParams, useSearchParams} from 'react-router-dom';
import {api, Header, Notice, post, useWorkspace} from './workspace';
import {MessageForm} from './MessageForm';

export function NewBook() {
  const {workspace, name, organization, refresh} = useWorkspace();
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [organizationId, setOrganizationId] = useState(workspace.organizations[0]?.id || '');
  const [recipientId, setRecipientId] = useState('');
  const [contributors, setContributors] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const members = organization(organizationId)?.members.filter(id => id !== workspace.user.id) || [];
  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const {id} = await post('/books', {title, organizationId, recipientId, contributors});
      await refresh();
      navigate('/book/' + id);
    } catch (problem) {setError(problem.message);}
    finally {setBusy(false);}
  }
  return <div className="narrow">
    <Link className="back" to="/books">← My books</Link>
    <Header title="New book">Choose who the book is for and who can help write it.</Header>
    <form className="panel form" onSubmit={submit}>
      <label>Book title<input required maxLength="72" value={title} onChange={event => setTitle(event.target.value)} /></label>
      <label>Organization<select required value={organizationId} onChange={event => {
        setOrganizationId(event.target.value); setRecipientId(''); setContributors([]);
      }}>
        <option value="" disabled>Choose an organization</option>
        {workspace.organizations.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
      </select></label>
      <label>Recipient<select required value={recipientId} onChange={event => {
        setRecipientId(event.target.value); setContributors(current => current.filter(id => id !== event.target.value));
      }}>
        <option value="">Choose a member</option>
        {members.map(id => <option key={id} value={id}>{name(id)}</option>)}
      </select></label>
      {!members.length && <p>Add members in <Link to="/organizations">Organizations</Link> to create a book for them.</p>}
      {recipientId && members.length > 1 && <fieldset><legend>Invite contributors</legend>
        <div className="choices">{members.filter(id => id !== recipientId).map(id => <label key={id} className="check">
          <input type="checkbox" checked={contributors.includes(id)} onChange={event =>
            setContributors(current => event.target.checked ? [...current, id] : current.filter(value => value !== id))} />{name(id)}
        </label>)}</div>
      </fieldset>}
      <Notice>{error}</Notice>
      <div><button disabled={busy || !members.length}>Create book</button></div>
    </form>
  </div>;
}

function DraftTools({book, onSaved}) {
  const {name, organization, workspace} = useWorkspace();
  const [type, setType] = useState('prompt');
  const [memberId, setMemberId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const available = (organization(book.organizationId)?.members || []).filter(id =>
    id !== book.ownerId && id !== book.recipientId && !book.contributors.includes(id));
  const path = '/books/' + book.id;
  async function save(event, endpoint) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    try {
      await post(path + endpoint, Object.fromEntries(new FormData(form)));
      form.reset();
      setMemberId('');
      setType('prompt');
      onSaved();
    } catch (problem) {setError(problem.message);}
    finally {setBusy(false);}
  }
  return <div className="draft-tools">
    <form className="panel form" onSubmit={event => save(event, '/envelopes')}>
      <h2>Add an envelope</h2>
      <label>Title<input name="title" required maxLength="80" placeholder="Open when you miss home" /></label>
      <label>How it opens<select value={type} onChange={event => setType(event.target.value)}>
        <option value="prompt">Open when the moment feels right</option><option value="date">Open on a date</option>
      </select></label>
      {type === 'date' && <label>Opening date<input name="date" type="date" required min={workspace.today} /></label>}
      <div><button disabled={busy}>Add envelope</button></div>
    </form>
    <section className="panel form contributor-card">
      <h2>Contributors</h2>
      <p className="muted">{book.contributors.length ? book.contributors.map(name).join(', ') : 'No contributors invited yet.'}</p>
      {available.length > 0 && <form className="form" onSubmit={event => save(event, '/contributors')}>
        <label>Invite a member<select name="memberId" required value={memberId} onChange={event => setMemberId(event.target.value)}>
          <option value="">Choose a member</option>
          {available.map(id => <option key={id} value={id}>{name(id)}</option>)}
        </select></label>
        <div><button className="outline" disabled={busy}>Invite contributor</button></div>
      </form>}
    </section>
    <Notice>{error}</Notice>
  </div>;
}

function formatDate(date) {
  return new Date(date + 'T12:00:00Z').toLocaleDateString('en', {dateStyle: 'long', timeZone: 'UTC'});
}

function Envelope({entry, book, reader, onSaved}) {
  const {name} = useWorkspace();
  const [open, setOpen] = useState(false);
  const [writing, setWriting] = useState(false);
  const path = '/books/' + book.id + '/envelopes/' + entry.id + '/messages';
  return <article className="panel envelope">
    <div className="envelope-header">
      <div><h3>{entry.title}</h3><p className="muted">{entry.date ? 'Opens ' + formatDate(entry.date) : 'Open whenever you’re ready'}</p></div>
      {entry.locked ? <span className="status">Sealed</span> : <button className="outline" aria-expanded={open}
        aria-label={(open ? 'Close ' : 'Open ') + entry.title} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Open envelope'}</button>}
    </div>
    {open && !entry.locked && <div className="envelope-content">
      {!entry.messages.length && <p className="muted">This envelope is empty.</p>}
      {entry.messages.map((note, index) => <div className="note" key={index}>
        <h4>{name(note.authorId)}{!reader && note.audience === 'private' && <span className="status">Private</span>}</h4>
        {note.hidden ? <p className="muted">This message is private to the author and recipient.</p> : <>
          {note.body && <p className="note-body">{note.body}</p>}
          {note.media.map(asset => asset.kind === 'photo'
            ? <img className="note-photo" key={asset.id} src={'/api/media/' + asset.id} alt={asset.caption || 'Photo attached to the message'} />
            : <div className="note-audio" key={asset.id}>
              {asset.caption && <p className="muted">{asset.caption}</p>}
              <audio controls preload="metadata" src={'/api/media/' + asset.id} aria-label={asset.caption || 'Voice note'} />
            </div>)}
        </>}
      </div>)}
      {!reader && book.canContribute && (writing
        ? <MessageForm path={path} onCancel={() => setWriting(false)} onSaved={() => {setWriting(false); onSaved();}} />
        : <button className="outline" onClick={() => setWriting(true)}>Write a message</button>)}
    </div>}
  </article>;
}

function ShareReview({book, onSaved}) {
  const {name} = useWorkspace();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const count = book.envelopes.reduce((total, entry) => total + entry.messages.length, 0);
  async function share() {
    setError('');
    setBusy(true);
    try {
      await post('/books/' + book.id + '/share');
      onSaved();
      navigate('/book/' + book.id, {replace: true});
    } catch (problem) {setError(problem.message);}
    finally {setBusy(false);}
  }
  return <section className="panel form">
    <h2>Share with {name(book.recipientId)}</h2>
    <p>{book.title} will appear in their Received library with {book.envelopes.length} envelopes and {count} {count === 1 ? 'message' : 'messages'}. Dated envelopes stay sealed until their opening date.</p>
    <p>Contributions close when you share the book.</p>
    {!count && <p className="muted">Add a message before sharing.</p>}
    <Notice>{error}</Notice>
    <div><button disabled={!count || busy} onClick={share}>{busy ? 'Sharing…' : 'Share book'}</button></div>
  </section>;
}

export function Book() {
  const {id} = useParams();
  const [search] = useSearchParams();
  const preview = search.get('view') === 'preview';
  const review = search.get('view') === 'share';
  const {workspace, name, organization, refresh} = useWorkspace();
  const [result, setResult] = useState({});
  const [revision, setRevision] = useState(0);
  const path = '/books/' + id + (preview ? '?preview=1' : '');
  useEffect(() => {
    const controller = new AbortController();
    api(path, {signal: controller.signal}).then(book => setResult({path, book})).catch(problem => {
      if (problem.name !== 'AbortError') setResult({path, error: problem.message});
    });
    return () => controller.abort();
  }, [path, revision]);
  function updated() {
    setRevision(number => number + 1);
    refresh().catch(() => {});
  }
  const {book, error} = result.path === path ? result : {};
  if (error) return <><Link className="back" to="/books">← My books</Link><Notice>{error}</Notice></>;
  if (!book) return <p role="status">Opening book…</p>;
  const recipient = book.recipientId === workspace.user.id;
  const reader = recipient || preview;
  const base = '/book/' + book.id;
  const editing = book.canOrganize && !preview && !review;
  const back = preview || review ? [base, 'Back to book'] : recipient ? ['/received', 'Received']
    : book.ownerId === workspace.user.id ? ['/books', 'My books'] : ['/contributions', 'Contributions'];
  return <div className="book-page">
    <Link className="back" to={back[0]}>← {back[1]}</Link>
    <Header eyebrow={preview ? 'Recipient preview' : organization(book.organizationId)?.name} title={book.title}
      action={editing && <div className="row">
        <Link className="button outline" to={base + '?view=preview'}>Preview book</Link>
        <Link className="button" to={base + '?view=share'}>Review &amp; share</Link>
      </div>}>
      {recipient ? 'From ' + name(book.ownerId) : 'For ' + name(book.recipientId)} · {book.shared ? 'Shared' : 'Draft'}
    </Header>
    {preview && <p className="panel preview-note">This is how the book will look to {name(book.recipientId)}. Private messages from other contributors stay hidden in this preview.</p>}
    {review && book.canOrganize ? <ShareReview book={book} onSaved={updated} /> : <>
      {editing && <DraftTools key={id} book={book} onSaved={updated} />}
      <section className="envelopes">
        <h2>Envelopes</h2>
        {book.envelopes.length ? book.envelopes.map(entry => <Envelope key={book.id + entry.id + (reader ? '-reader' : '-editor')}
          entry={entry} book={book} reader={reader} onSaved={updated} />)
          : <p className="panel muted">No envelopes have been added yet.</p>}
      </section>
    </>}
  </div>;
}
