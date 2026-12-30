import {useEffect, useId, useRef, useState} from 'react';
import {Link, useLocation, useNavigate, useParams, useSearchParams} from 'react-router-dom';
import {api, Header, Notice, post, useWorkspace} from './workspace';
import {MessageEditForm, MessageFields, MessageForm, useMessageAttachments} from './MessageForm';

export function NewBook() {
  const {workspace, name, organization, refresh} = useWorkspace();
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [organizationId, setOrganizationId] = useState(workspace.organizations[0]?.id || '');
  const [recipientId, setRecipientId] = useState('');
  const [contributors, setContributors] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {refresh().catch(() => {});}, [refresh]);
  const selectedOrganizationId = organizationId || workspace.organizations[0]?.id || '';
  const members = organization(selectedOrganizationId)?.members.filter(id => id !== workspace.user.id) || [];
  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const {id} = await post('/books', {title, organizationId: selectedOrganizationId, recipientId, contributors});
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
      <label>Organization<select required value={selectedOrganizationId} onChange={event => {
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
      {!workspace.organizations.length
        ? <p>Create an organization in <Link to="/organizations">Organizations</Link> before creating a book.</p>
        : !members.length && <p>Add members in <Link to="/organizations">Organizations</Link> to create a book for them.</p>}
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

export function RecentlyDeleted() {
  const {refresh} = useWorkspace();
  const [result, setResult] = useState({});
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api('/trash', {signal:controller.signal}).then(data => setResult({revision,data})).catch(problem => {
      if (problem.name !== 'AbortError') setResult({revision,error:problem.message});
    });
    return () => controller.abort();
  }, [revision]);
  async function restore(key, endpoint) {
    setBusy(key);
    setError('');
    try {
      await post(endpoint, {});
      setRevision(value => value + 1);
      refresh().catch(() => {});
    } catch (problem) {setError(problem.message);}
    finally {setBusy('');}
  }
  const data = result.revision === revision ? result.data : null;
  const deletedBooks = data?.books || [];
  const deletedEnvelopes = data?.envelopes || [];
  const deletedAlbums = data?.albums || [];
  return <div>
    <Link className="back" to="/books">← My books</Link>
    <Header title="Recently deleted">Envelope books, photo books, and envelopes you deleted can be restored here.</Header>
    <Notice>{error || (result.revision === revision ? result.error : '')}</Notice>
    {result.revision !== revision && !error && <p role="status">Loading deleted items…</p>}
    {result.revision === revision && !result.error && !deletedBooks.length && !deletedEnvelopes.length && !deletedAlbums.length &&
      <p className="panel muted">Nothing has been deleted yet.</p>}
    {!!deletedAlbums.length && <section className="recently-deleted">
      <h2>Photo books</h2>
      <div className="library-stack">{deletedAlbums.map(item => {
        const key = 'album-' + item.id;
        return <article className="panel deleted-item" key={key}>
          <div><h3>{item.title}</h3><p className="muted">Deleted {new Date(item.deletedAt).toLocaleDateString()}</p></div>
          <div className="row">
            <button type="button" className="outline" disabled={!!busy} onClick={() => restore(key,'/trash/albums/' + item.id + '/restore')}>
              {busy === key ? 'Restoring…' : 'Restore'}
            </button>
            <ConfirmAction itemName={item.title} description="This photo book and all its photos will be permanently deleted."
              endpoint={'/trash/albums/' + item.id} label="Delete permanently" heading="Delete permanently?"
              confirmLabel="Delete permanently" restoreMessage="This cannot be undone."
              onDone={() => {setRevision(value => value + 1); refresh().catch(() => {});}} />
          </div>
        </article>;
      })}</div>
    </section>}
    {!!deletedBooks.length && <section className="recently-deleted">
      <h2>Books</h2>
      <div className="library-stack">{deletedBooks.map(item => {
        const key = 'book-' + item.id;
        return <article className="panel deleted-item" key={key}>
          <div><h3>{item.title}</h3><p className="muted">Deleted {new Date(item.deletedAt).toLocaleDateString()}</p></div>
          <div className="row">
            <button type="button" className="outline" disabled={!!busy} onClick={() => restore(key,'/trash/books/' + item.id + '/restore')}>
              {busy === key ? 'Restoring…' : 'Restore'}
            </button>
            <ConfirmAction itemName={item.title} description="This book, its envelopes, and all attachments will be permanently deleted."
              endpoint={'/trash/books/' + item.id} label="Delete permanently" heading="Delete permanently?"
              confirmLabel="Delete permanently" restoreMessage="This cannot be undone."
              onDone={() => {setRevision(value => value + 1); refresh().catch(() => {});}} />
          </div>
        </article>;
      })}</div>
    </section>}
    {!!deletedEnvelopes.length && <section className="recently-deleted">
      <h2>Envelopes</h2>
      <div className="library-stack">{deletedEnvelopes.map(item => {
        const key = 'envelope-' + item.bookId + '-' + item.id;
        return <article className="panel deleted-item" key={key}>
          <div><h3>{item.title}</h3><p className="muted">In {item.bookTitle} · Deleted {new Date(item.deletedAt).toLocaleDateString()}</p></div>
          <div className="row">
            <button type="button" className="outline" disabled={!!busy} onClick={() => restore(key,
              '/trash/books/' + item.bookId + '/envelopes/' + item.id + '/restore')}>
              {busy === key ? 'Restoring…' : 'Restore'}
            </button>
            <ConfirmAction itemName={item.title} description="This envelope and its messages will be permanently deleted."
              endpoint={'/trash/books/' + item.bookId + '/envelopes/' + item.id} label="Delete permanently"
              heading="Delete permanently?" confirmLabel="Delete permanently" restoreMessage="This cannot be undone."
              onDone={() => {setRevision(value => value + 1); refresh().catch(() => {});}} />
          </div>
        </article>;
      })}</div>
    </section>}
  </div>;
}

export function ConfirmAction({itemName, description, endpoint, onDone, method = 'DELETE', label = 'Delete',
  heading = 'Move to Recently deleted?', confirmLabel = 'Move to Recently deleted', restoreMessage = 'You can restore it later from Recently deleted.'}) {
  const dialog = useRef(null);
  const headingId = 'delete-heading-' + useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function remove() {
    setBusy(true);
    setError('');
    try {
      await api(endpoint, {method});
      await onDone?.();
      if (dialog.current?.open) dialog.current.close();
    } catch (problem) {setError(problem.message);}
    finally {setBusy(false);}
  }
  return <>
    <button type="button" className="text-button danger-link" onClick={() => {
      setError('');
      dialog.current.showModal();
    }}>{label}</button>
    <dialog ref={dialog} className="confirm-dialog" aria-labelledby={headingId}>
      <h2 id={headingId}>{heading}</h2>
      <p><strong>{itemName}</strong> — {description}</p>
      {restoreMessage && <p className="muted">{restoreMessage}</p>}
      <Notice>{error}</Notice>
      <div className="row">
        <button type="button" className="outline" disabled={busy} onClick={() => dialog.current.close()}>Cancel</button>
        <button type="button" className="danger" disabled={busy} onClick={remove}>
          {busy ? 'Please wait…' : confirmLabel}
        </button>
      </div>
    </dialog>
  </>;
}

function BookTools({book, onSaved, onDeleted}) {
  const {name, organization} = useWorkspace();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(book.title);
  const [recipientId, setRecipientId] = useState(book.recipientId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const members = (organization(book.organizationId)?.members || []).filter(id => id !== book.ownerId);
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/books/' + book.id, {method:'PATCH',body:{
        title,
        ...(!book.shared && members.length ? {recipientId} : {}),
      }});
      setEditing(false);
      onSaved();
    } catch (problem) {setError(problem.message);}
    finally {setBusy(false);}
  }
  return <section className="book-tools">
    <div className="row">
      <button type="button" className="outline" aria-expanded={editing} onClick={() => {
        setTitle(book.title);
        setRecipientId(book.recipientId);
        setError('');
        setEditing(value => !value);
      }}>{editing ? 'Cancel edit' : 'Edit book'}</button>
      {book.shared && book.canOrganize && <ConfirmAction itemName={book.title}
        description="The recipient will no longer see this book in Received until you share it again."
        endpoint={'/books/' + book.id + '/share'} method="DELETE"
        label="Unshare book" heading="Move book back to Draft?" confirmLabel="Move to Draft"
        restoreMessage="" onDone={onSaved} />}
      <ConfirmAction itemName={book.title} description="The book and its envelopes will be moved to Recently deleted."
        endpoint={'/books/' + book.id} onDone={onDeleted} />
    </div>
    {editing && <form className="panel form" onSubmit={save}>
      <label>Book title<input value={title} onChange={event => setTitle(event.target.value)} required maxLength="72" /></label>
      {!book.shared && members.length > 0 && <label>Recipient
        <select value={recipientId} onChange={event => setRecipientId(event.target.value)} required>
          {members.map(id => <option key={id} value={id}>{name(id)}</option>)}
        </select>
      </label>}
      <Notice>{error}</Notice>
      <div className="row"><button disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        <button type="button" className="outline" disabled={busy} onClick={() => setEditing(false)}>Cancel</button></div>
    </form>}
  </section>;
}

function DraftTools({book, showContributors = true, onSaved}) {
  const {name, organization, workspace} = useWorkspace();
  const [type, setType] = useState('prompt');
  const [memberId, setMemberId] = useState('');
  const [envelopeError, setEnvelopeError] = useState('');
  const [envelopeBusy, setEnvelopeBusy] = useState(false);
  const [contributorError, setContributorError] = useState('');
  const [contributorBusy, setContributorBusy] = useState(false);
  const [removingContributorId, setRemovingContributorId] = useState('');
  const attachments = useMessageAttachments(setEnvelopeError);
  const available = (organization(book.organizationId)?.members || []).filter(id =>
    id !== book.ownerId && id !== book.recipientId && !book.contributors.includes(id));
  const path = '/books/' + book.id;
  async function addEnvelope(event) {
    event.preventDefault();
    if (attachments.recording || attachments.permission) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const sizeError = attachments.appendTo(data);
    if (sizeError) {
      setEnvelopeError(sizeError);
      return;
    }
    setEnvelopeBusy(true);
    setEnvelopeError('');
    try {
      const created = await post(path + '/envelopes', data);
      form.reset();
      attachments.reset();
      setType('prompt');
      onSaved(created?.id);
    } catch (problem) {setEnvelopeError(problem.message);}
    finally {setEnvelopeBusy(false);}
  }
  async function inviteContributor(event) {
    event.preventDefault();
    setContributorBusy(true);
    setContributorError('');
    try {
      await post(path + '/contributors', {memberId});
      setMemberId('');
      onSaved();
    } catch (problem) {setContributorError(problem.message);}
    finally {setContributorBusy(false);}
  }
  async function removeContributor(id) {
    setRemovingContributorId(id);
    setContributorError('');
    try {
      await api(path + '/contributors/' + id, {method: 'DELETE'});
      onSaved();
    } catch (problem) {setContributorError(problem.message);}
    finally {setRemovingContributorId('');}
  }
  return <div className={showContributors ? 'draft-tools' : 'draft-tools single-column'}>
    <form className="panel form" onSubmit={addEnvelope}>
      <h2>Add an envelope</h2>
      <label>Title<input name="title" required maxLength="80" placeholder="Open when you miss home" /></label>
      <label>How it opens<select value={type} onChange={event => setType(event.target.value)}>
        <option value="prompt">Open when the moment feels right</option><option value="date">Open on a date</option>
      </select></label>
      {type === 'date' && <label>Opening date<input name="date" type="date" required min={workspace.today} /></label>}
      <MessageFields attachments={attachments} busy={envelopeBusy} rows={3} label="Message"
        hint="Optional; you can add more messages later" placeholder="Write the first message for this envelope" />
      <Notice>{envelopeError}</Notice>
      <div><button disabled={envelopeBusy || attachments.recording || attachments.permission}>
        {envelopeBusy ? 'Adding…' : 'Add envelope'}
      </button></div>
    </form>
    {showContributors && <section className="panel form contributor-card">
      <h2>Contributors</h2>
      {book.contributors.length ? <ul className="contributor-list">{book.contributors.map(id =>
        <li key={id}><span>{name(id)}</span>
          <button type="button" className="pill-remove" aria-label={'Remove ' + name(id)}
            disabled={removingContributorId === id} onClick={() => removeContributor(id)}>×</button>
        </li>)}</ul> : <p className="muted">No contributors invited yet.</p>}
      <Notice>{contributorError}</Notice>
      {available.length > 0 && <form className="form" onSubmit={inviteContributor}>
        <label>Invite a member<select name="memberId" required value={memberId} onChange={event => setMemberId(event.target.value)}>
          <option value="">Choose a member</option>
          {available.map(id => <option key={id} value={id}>{name(id)}</option>)}
        </select></label>
        <div><button className="outline" disabled={contributorBusy}>Invite contributor</button></div>
      </form>}
    </section>}
  </div>;
}

function formatDate(date) {
  return new Date(date + 'T12:00:00Z').toLocaleDateString('en', {dateStyle: 'long', timeZone: 'UTC'});
}

function Envelope({entry, book, reader, canEdit, defaultOpen = false, onSaved}) {
  const {name, workspace} = useWorkspace();
  const [open, setOpen] = useState(defaultOpen);
  const [writing, setWriting] = useState(false);
  const [editingMessageId, setEditingMessageId] = useState('');
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(entry.title);
  const [date, setDate] = useState(entry.date || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const editable = !reader && (entry.canEdit ?? canEdit);
  const totalMessages = book.envelopes.reduce((total, item) => total + item.messages.length, 0);
  const envelopeDeleteNote = book.shared && entry.messages.length > 0 && totalMessages === entry.messages.length
    ? ' This contains the last message in a shared book, so the book will move back to Draft.' : '';
  const messageDeleteNote = book.shared && totalMessages === 1
    ? ' Because this is the last message in a shared book, the book will move back to Draft.' : '';
  const path = '/books/' + book.id + '/envelopes/' + entry.id + '/messages';
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/books/' + book.id + '/envelopes/' + entry.id, {method:'PATCH',body:{title,date}});
      setEditing(false);
      onSaved();
    } catch (problem) {setError(problem.message);}
    finally {setBusy(false);}
  }
  return <article className="panel envelope">
    <div className="envelope-header">
      <div><h3>{entry.title}</h3><p className="muted">
        {entry.date ? 'Opens ' + formatDate(entry.date) : 'Open whenever you’re ready'}
        {!entry.locked && ' · ' + (entry.messages.length === 1 ? '1 message' : entry.messages.length + ' messages')}
      </p></div>
      <div className="row">
        {!reader && book.canContribute && !(open && writing) && <button type="button" className="outline" onClick={() => {
          setEditing(false);
          setEditingMessageId('');
          setOpen(true);
          setWriting(true);
        }}>Add message</button>}
        {editable && <>
          <button type="button" className="outline" aria-expanded={editing} onClick={() => {
            setTitle(entry.title);
            setDate(entry.date || '');
            setError('');
            setEditing(value => !value);
          }}>{editing ? 'Cancel edit' : 'Edit'}</button>
          <ConfirmAction itemName={entry.title}
            description={'This envelope and its messages will be moved to Recently deleted.' + envelopeDeleteNote}
            endpoint={'/books/' + book.id + '/envelopes/' + entry.id} onDone={onSaved} />
        </>}
        {entry.locked ? <span className="status">Sealed</span> : <button type="button" className="outline" aria-expanded={open}
          aria-label={(open ? 'Close ' : 'Open ') + entry.title} onClick={() => {
            if (open) {
              setWriting(false);
              setEditingMessageId('');
            }
            setOpen(!open);
          }}>{open ? 'Close' : 'Open envelope'}</button>}
      </div>
    </div>
    {editing && <form className="envelope-edit form" onSubmit={save}>
      <label>Envelope title<input value={title} onChange={event => setTitle(event.target.value)} required maxLength="80" /></label>
      <label>Opening date <span className="muted">Optional; leave blank to open any time</span>
        <input type="date" value={date} min={entry.date && entry.date < workspace.today ? entry.date : workspace.today}
          onChange={event => setDate(event.target.value)} /></label>
      <Notice>{error}</Notice>
      <div className="row"><button disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        <button type="button" className="outline" disabled={busy} onClick={() => setEditing(false)}>Cancel</button></div>
    </form>}
    {open && !entry.locked && <div className="envelope-content">
      {!entry.messages.length && <p className="muted">This envelope is empty.</p>}
      {entry.messages.map((note, index) => editingMessageId && editingMessageId === note.id
        ? <MessageEditForm key={note.id} path={path + '/' + note.id} note={note}
          onCancel={() => setEditingMessageId('')}
          onSaved={() => {setEditingMessageId(''); onSaved();}} />
        : <div className="note" key={note.id || index}>
          <div className="note-header">
            <h4>{name(note.authorId)}{!reader && note.audience === 'private' && <span className="status">Private</span>}</h4>
            {!reader && (note.canEdit || note.canDelete) && <div className="row">
              {note.canEdit && note.id && <button type="button" className="text-button" onClick={() => {
                setWriting(false);
                setEditingMessageId(note.id);
              }}>Edit</button>}
              {note.canDelete && note.id && <ConfirmAction itemName="This message"
                description={'This message and any attachments will be permanently deleted.' + messageDeleteNote}
                endpoint={path + '/' + note.id} heading="Delete this message?" confirmLabel="Delete message"
                restoreMessage="This cannot be undone." onDone={onSaved} />}
            </div>}
          </div>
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
        : <button className="outline" onClick={() => {setEditingMessageId(''); setWriting(true);}}>Write a message</button>)}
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
  const location = useLocation();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const preview = search.get('view') === 'preview';
  const {workspace, name, organization, refresh} = useWorkspace();
  const [result, setResult] = useState({});
  const [revision, setRevision] = useState(0);
  const [openedEnvelopeId, setOpenedEnvelopeId] = useState('');
  const path = '/books/' + id + (preview ? '?preview=1' : '');
  useEffect(() => {refresh().catch(() => {});}, [id, refresh]);
  useEffect(() => {
    const controller = new AbortController();
    api(path, {signal: controller.signal}).then(book => setResult({path, book})).catch(problem => {
      if (problem.name !== 'AbortError') setResult({path, error: problem.message});
    });
    return () => controller.abort();
  }, [path, revision]);
  function updated(createdId) {
    if (typeof createdId === 'string' && createdId) setOpenedEnvelopeId(createdId);
    setRevision(number => number + 1);
    refresh().catch(() => {});
  }
  const {book, error} = result.path === path ? result : {};
  if (error) return <><Link className="back" to="/books">← My books</Link><Notice>{error}</Notice></>;
  if (!book) return <p role="status">Opening book…</p>;
  const review = search.get('view') === 'share' && !book.shared;
  const recipient = book.recipientId === workspace.user.id;
  const reader = recipient || preview;
  const base = '/book/' + book.id;
  const organizing = book.canOrganize && !preview && !review;
  const editing = book.canEdit && !preview && !review;
  const back = preview || review ? [base, 'Back to book']
    : recipient ? ['/received', 'Received']
      : location.state?.from === 'contributions' ? ['/contributions', 'Contributions']
        : book.ownerId === workspace.user.id ? ['/books', 'My books'] : ['/contributions', 'Contributions'];
  return <div className="book-page">
    <Link className="back" to={back[0]}>← {back[1]}</Link>
    <Header eyebrow={preview ? 'Recipient preview' : (organization(book.organizationId)?.name || book.organizationName)} title={book.title}
      action={organizing && <div className="row">
        <Link className="button outline" to={base + '?view=preview'}>Preview book</Link>
        {!book.shared && <Link className="button" to={base + '?view=share'}>Review &amp; share</Link>}
      </div>}>
      {recipient ? 'From ' + name(book.ownerId) : 'For ' + name(book.recipientId)} · {book.shared ? 'Shared' : 'Draft'}
    </Header>
    {preview && <p className="panel preview-note">This is how the book will look to {name(book.recipientId)}. Private messages from other contributors stay hidden in this preview.</p>}
    {review && book.canOrganize ? <ShareReview book={book} onSaved={updated} /> : <>
      {editing && <DraftTools key={id} book={book} showContributors={organizing} onSaved={updated} />}
      {organizing && <BookTools key={book.id} book={book} onSaved={updated} onDeleted={async() => {
        await refresh();
        navigate('/books', {replace:true});
      }} />}
      <section className="envelopes">
        <h2>Envelopes</h2>
        {book.envelopes.length ? book.envelopes.map(entry => <Envelope key={book.id + entry.id + (reader ? '-reader' : '-editor')}
          entry={entry} book={book} reader={reader} canEdit={entry.canEdit} defaultOpen={entry.id === openedEnvelopeId} onSaved={updated} />)
          : <p className="panel muted">No envelopes have been added yet.</p>}
      </section>
    </>}
  </div>;
}
