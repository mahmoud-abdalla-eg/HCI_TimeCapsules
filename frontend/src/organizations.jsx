import {useState} from 'react';
import {Link} from 'react-router-dom';
import {Header, Notice, post, useWorkspace} from './workspace';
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
  return <form className="form" onSubmit={submit}>
    <label>Add a demo member<select required value={memberId} onChange={event => setMemberId(event.target.value)}>
      <option value="">Choose a person</option>
      {people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
    </select></label>
    <Notice>{error}</Notice>
    <div><button className="outline" disabled={busy}>Add member</button></div>
  </form>;
}

export function Organizations() {
  const {workspace, name, refresh} = useWorkspace();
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
      {workspace.organizations.map(group => {
        const books = workspace.books.filter(book => book.organizationId === group.id);
        return <article className="panel form" key={group.id}>
          <div className="organization-card-header">
            <h2>{group.name}</h2>
            {group.ownerId !== workspace.user.id && <ConfirmAction itemName={group.name}
              description="You will leave this organization. Books you own or contribute to will stay in your account."
              endpoint={'/organizations/' + group.id + '/members/me'} method="DELETE"
              label="Leave organization" heading="Leave this organization?" confirmLabel="Leave organization"
              restoreMessage="You can be invited back by the organization owner." onDone={refresh} />}
          </div>
          <dl className="details"><dt>Members</dt><dd>{group.members.map(name).join(', ')}</dd></dl>
          <div><h3>Books</h3>{books.length ? <ul className="book-links">{books.map(book => <li key={book.id}>
            <Link to={'/book/' + book.id}>{book.title}</Link>
          </li>)}</ul> : <p className="muted">No books to show here yet.</p>}</div>
          <AddMember group={group} />
        </article>;
      })}
    </div>
  </>;
}
