import {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {api, Header, Notice, post, useWorkspace} from './workspace';
import {ConfirmAction} from './books';

function AddMember({group}) {
  const {workspace, refresh} = useWorkspace();
  const [memberId, setMemberId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const people = workspace.people.filter(person => !group.members.includes(person.id));
  if (group.ownerId !== workspace.user.id || !people.length) return null;
  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await post('/organizations/' + group.id + '/members', {memberId});
      await refresh();
      setMemberId('');
    } catch (problem) {setError(problem.message);}
    finally {setBusy(false);}
  }
  return <section className="organization-add-member"><form className="form" onSubmit={submit}>
    <label>Add a demo member<select required value={memberId} onChange={event => setMemberId(event.target.value)}>
      <option value="">Choose a person</option>
      {people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
    </select></label>
    <Notice>{error}</Notice>
    <div><button className="outline" disabled={busy}>Add member</button></div>
  </form></section>;
}

function OrganizationCard({group, books}) {
  const {workspace, name, refresh} = useWorkspace();
  const [editing, setEditing] = useState(false);
  const [orgName, setOrgName] = useState(group.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [removingId, setRemovingId] = useState('');
  const isOwner = group.ownerId === workspace.user.id;

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/organizations/' + group.id, {method: 'PATCH', body: {name: orgName}});
      await refresh();
      setEditing(false);
    } catch (problem) {setError(problem.message);}
    finally {setBusy(false);}
  }

  async function removeMember(id) {
    setRemovingId(id);
    setError('');
    try {
      await api('/organizations/' + group.id + '/members/' + id, {method: 'DELETE'});
      await refresh();
    } catch (problem) {setError(problem.message);}
    finally {setRemovingId('');}
  }

  return <article className="panel organization-card">
    <div className="organization-card-header">
      <div><p className="eyebrow">Organization</p><h2>{group.name}</h2></div>
      {isOwner ? <div className="row">
        <button type="button" className="outline" aria-expanded={editing} onClick={() => {
          setOrgName(group.name);
          setError('');
          setEditing(value => !value);
        }}>{editing ? 'Cancel edit' : 'Edit'}</button>
        <ConfirmAction itemName={group.name} description="This organization will be permanently deleted."
          endpoint={'/organizations/' + group.id} heading="Delete this organization?"
          confirmLabel="Delete organization"
          restoreMessage="Delete any active books in this organization first. Any deleted books from this organization in Recently deleted will also be permanently removed."
          onDone={refresh} />
      </div> : <ConfirmAction itemName={group.name}
        description="You will leave this organization. Books you own or contribute to will stay in your account."
        endpoint={'/organizations/' + group.id + '/members/me'} method="DELETE"
        label="Leave organization" heading="Leave this organization?" confirmLabel="Leave organization"
        restoreMessage="You can be invited back by the organization owner." onDone={refresh} />}
    </div>
    {editing && <form className="form" onSubmit={save}>
      <label>Organization name<input required maxLength="60" value={orgName} onChange={event => setOrgName(event.target.value)} /></label>
      <div className="row">
        <button disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        <button type="button" className="outline" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
      </div>
    </form>}
    <Notice>{error}</Notice>
    <section className="organization-section">
      <div className="organization-section-heading"><h3>Members</h3><span>{group.members.length}</span></div>
      <ul className="organization-members">{group.members.map(id =>
        <li key={id} className="member-pill"><span>{name(id)}</span>
          {isOwner && id !== group.ownerId && <button type="button" className="pill-remove"
            aria-label={'Remove ' + name(id)} disabled={removingId === id}
            onClick={() => removeMember(id)}>×</button>}
        </li>)}</ul>
    </section>
    <section className="organization-section">
      <div className="organization-section-heading"><h3>Books</h3><span>{books.length}</span></div>
      {books.length ? <ul className="book-links">{books.map(book => <li key={book.id}>
        <Link to={'/book/' + book.id}>{book.title}</Link>
      </li>)}</ul> : <p className="muted">No books to show here yet.</p>}
    </section>
    <AddMember group={group} />
  </article>;
}

export function Organizations() {
  const {workspace, refresh} = useWorkspace();
  useEffect(() => {refresh().catch(() => {});}, [refresh]);
  const [visible, setVisible] = useState(false);
  const [title, setTitle] = useState('');
  const [members, setMembers] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await post('/organizations', {name: title, members});
      await refresh();
      setVisible(false);
      setTitle('');
      setMembers([]);
    } catch (problem) {setError(problem.message);}
    finally {setBusy(false);}
  }
  return <>
    <Header title="Organizations" action={<button className={visible ? 'outline' : ''} onClick={() => setVisible(!visible)}>
      {visible ? 'Cancel' : 'New organization'}
    </button>}>Your groups and the books you can access in each one.</Header>
    {visible && <form className="panel form create-form" onSubmit={submit}>
      <h2>New organization</h2>
      <label>Name<input required maxLength="60" value={title} onChange={event => setTitle(event.target.value)} /></label>
      <fieldset><legend>Invite members</legend><div className="choices">
        {workspace.people.filter(person => person.id !== workspace.user.id).map(person => <label className="check" key={person.id}>
          <input type="checkbox" checked={members.includes(person.id)} onChange={event => setMembers(current =>
            event.target.checked ? [...current, person.id] : current.filter(id => id !== person.id))} />{person.name}
        </label>)}
      </div></fieldset>
      <Notice>{error}</Notice>
      <div><button disabled={busy}>Create organization</button></div>
    </form>}
    <div className="card-grid">
      {workspace.organizations.map(group => <OrganizationCard key={group.id} group={group}
        books={workspace.books.filter(book => book.organizationId === group.id)} />)}
    </div>
  </>;
}
