import {useEffect, useRef, useState} from 'react';
import {Link, useNavigate, useParams} from 'react-router-dom';
import {api, Brand, Header, Notice, post, useWorkspace} from './workspace';
import {downloadPhotoArchive} from './photo-download';
import {ConfirmAction} from './books';

function useAlbumRequest(path) {
  const [result, setResult] = useState(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const cancel = new AbortController();
    api(path, {signal: cancel.signal}).then(data => setResult({path, data})).catch(error => {
      if (error.name !== 'AbortError') setResult({path, error: error.message});
    });
    return () => cancel.abort();
  }, [path, revision]);
  return {...(result?.path === path ? result : {}), refresh: () => setRevision(i => i + 1)};
}

export function AlbumLibrary() {
  const {data: albums, error, refresh} = useAlbumRequest('/albums');
  return <section>
    <div className="library-subheading"><h2>Photo books</h2><Link className="button outline" to="/new-album">New photo book</Link></div>
    <Notice>{error}</Notice>
    {albums?.length ? <div className="library-stack">{albums.map(album =>
      <article className="panel book-tile album-tile" key={album.id}>
        <div>
          <p className="eyebrow">Photo album</p>
          <h2><Link to={'/album/' + album.id}>{album.title}</Link></h2>
          <p className="muted">{album.count} {album.count === 1 ? 'photo' : 'photos'}</p>
        </div>
        <div className="album-tile-side">
          {album.cover && <img src={album.cover} alt="" />}
          <ConfirmAction itemName={album.title} description="This photo book and its photos will be moved to Recently deleted."
            endpoint={'/albums/' + album.id} onDone={refresh} />
        </div>
      </article>)}</div>
      : albums && <p className="panel muted">Start a photo book for a trip, a night out, or a family gathering.</p>}
  </section>;
}

export function NewAlbum() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  async function create(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const values = Object.fromEntries(new FormData(event.currentTarget));
      const {id} = await post('/albums', values);
      navigate('/album/' + id);
    } catch (error) {setError(error.message);}
    finally {setBusy(false);}
  }
  return <div className="narrow">
    <Link className="back" to="/books">← My books</Link>
    <Header title="New photo book" />
    <form className="panel form" onSubmit={create}>
      <label>Book title<input name="title" required maxLength="72" /></label>
      <label>A note about the book <span className="muted">Optional</span><textarea name="description" rows="3" maxLength="240" /></label>
      <Notice>{error}</Notice>
      <div><button disabled={busy}>Create photo book</button></div>
    </form>
  </div>;
}

function Gallery({album, canManage = false, onUpdated}) {
  const [index, setIndex] = useState(0);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState([]);
  const [downloading, setDownloading] = useState(false);
  const [deletingSelected, setDeletingSelected] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [downloadStatus, setDownloadStatus] = useState('');
  const [editingPhotoId, setEditingPhotoId] = useState('');
  const [caption, setCaption] = useState('');
  const [savingCaption, setSavingCaption] = useState(false);
  const [captionError, setCaptionError] = useState('');
  const dialog = useRef(null);
  const bulkDeleteDialog = useRef(null);
  const photos = album.photos;
  if (!photos.length) return <p className="panel muted">This photo book is empty.</p>;
  const safeIndex = Math.min(index, photos.length - 1);
  const active = photos[safeIndex] || photos[0];
  function open(i) {
    setIndex(i);
    dialog.current.showModal();
  }
  function move(offset) {
    setIndex(i => (Math.min(i, photos.length - 1) + offset + photos.length) % photos.length);
  }
  function togglePhoto(id) {
    setSelected(current => current.includes(id) ? current.filter(photoId => photoId !== id) : [...current, id]);
  }
  async function saveCaption(event, photoId) {
    event.preventDefault();
    setSavingCaption(true);
    setCaptionError('');
    try {
      await api('/albums/' + album.id + '/photos/' + photoId, {method: 'PATCH', body: {caption}});
      setEditingPhotoId('');
      onUpdated();
    } catch (error) {setCaptionError(error.message);}
    finally {setSavingCaption(false);}
  }
  async function deleteSelected() {
    setDeletingSelected(true);
    setDownloadError('');
    setDownloadStatus('');
    let deleted = 0;
    try {
      for (const photoId of selected) {
        await api('/albums/' + album.id + '/photos/' + photoId, {method: 'DELETE'});
        deleted++;
      }
      setSelected([]);
      setSelecting(false);
      bulkDeleteDialog.current.close();
      setDownloadStatus(deleted + (deleted === 1 ? ' photo deleted.' : ' photos deleted.'));
      onUpdated();
    } catch (error) {
      setDownloadError(deleted
        ? 'Deleted ' + deleted + ' of ' + selected.length + ' photos. ' + error.message
        : error.message);
      if (deleted) onUpdated();
    } finally {setDeletingSelected(false);}
  }
  async function download(photosToDownload, fromSelection = false) {
    setDownloading(true);
    setDownloadError('');
    setDownloadStatus('Preparing the download…');
    try {
      await downloadPhotoArchive(photosToDownload, album.title);
      setDownloadStatus(photosToDownload.length === photos.length ? 'All photos downloaded.' : photosToDownload.length + ' photos downloaded.');
      if (fromSelection) {
        setSelected([]);
        setSelecting(false);
      }
    } catch (error) {
      setDownloadStatus('');
      setDownloadError(error.message || 'The photos could not be downloaded. Please try again.');
    } finally {setDownloading(false);}
  }
  return <>
    <section className="gallery-tools" aria-label="Download photos">
      <p className="muted">Download the whole book as a ZIP or choose only the photos you want.</p>
      <div className="row">
        <button type="button" className="outline" disabled={downloading} onClick={() => download(photos)}>
          {downloading ? 'Preparing…' : 'Download all photos'}
        </button>
        <button type="button" className="outline" aria-pressed={selecting} onClick={() => {
          setSelecting(value => !value);
          setSelected([]);
          setDownloadError('');
          setDownloadStatus('');
        }}>{selecting ? 'Cancel selection' : 'Select photos'}</button>
        {selecting && <>
          <button type="button" className="text-button" onClick={() => setSelected(
            selected.length === photos.length ? [] : photos.map(photo => photo.id))}>
            {selected.length === photos.length ? 'Clear selection' : 'Select all'}
          </button>
          <button type="button" disabled={downloading || deletingSelected || !selected.length} onClick={() => download(
            photos.filter(photo => selected.includes(photo.id)), true)}>
            Download selected ({selected.length})
          </button>
          {canManage && <button type="button" className="danger outline" disabled={downloading || deletingSelected || !selected.length}
            onClick={() => {setDownloadError(''); bulkDeleteDialog.current.showModal();}}>
            Delete selected ({selected.length})
          </button>}
        </>}
      </div>
      <Notice>{downloadError}</Notice>
      {downloadStatus && <p role="status" className="muted">{downloadStatus}</p>}
    </section>
    {canManage && <dialog ref={bulkDeleteDialog} className="confirm-dialog" aria-label="Delete selected photos">
      <h2>Delete selected photos?</h2>
      <p><strong>{selected.length} {selected.length === 1 ? 'photo' : 'photos'}</strong> will be permanently removed from this photo book.{album.shareCode && selected.length === photos.length ? ' Because this removes all photos, the share link will automatically be turned off.' : ''}</p>
      <p className="muted">This cannot be undone.</p>
      <Notice>{downloadError}</Notice>
      <div className="row">
        <button type="button" className="outline" disabled={deletingSelected} onClick={() => bulkDeleteDialog.current.close()}>Cancel</button>
        <button type="button" className="danger" disabled={deletingSelected} onClick={deleteSelected}>
          {deletingSelected ? 'Deleting…' : 'Delete selected'}
        </button>
      </div>
    </dialog>}
    <div className="album-grid">
      {photos.map((photo, i) => <figure key={photo.id}>
        <div className="photo-frame">
          <button type="button" className="photo-button" onClick={() => selecting ? togglePhoto(photo.id) : open(i)}
            aria-label={(selecting ? (selected.includes(photo.id) ? 'Deselect photo ' : 'Select photo ') : 'View photo ') + (i + 1) + (photo.caption ? ', ' + photo.caption : '')}>
          <img src={photo.src} alt={photo.alt} loading={i > 2 ? 'lazy' : 'eager'} />
          </button>
          {selecting && <label className="photo-select">
            <input type="checkbox" checked={selected.includes(photo.id)} onChange={() => togglePhoto(photo.id)} />
            <span>Select</span>
          </label>}
        </div>
        {(photo.caption || photo.credit) && <figcaption>
          {photo.caption}
          {photo.credit && <a className="photo-credit" href={photo.credit.url} target="_blank" rel="noreferrer">
            {photo.credit.photographer} on Pexels
          </a>}
        </figcaption>}
        {canManage && !selecting && <>
          <div className="photo-actions">
            <button type="button" className="text-button" onClick={() => {
              setEditingPhotoId(editingPhotoId === photo.id ? '' : photo.id);
              setCaption(photo.caption || '');
              setCaptionError('');
            }}>{editingPhotoId === photo.id ? 'Cancel' : (photo.caption ? 'Edit caption' : 'Add caption')}</button>
            <ConfirmAction itemName={photo.caption || 'Photo ' + (i + 1)}
              description={'This photo will be removed from this photo book.' + (album.shareCode && photos.length === 1 ? ' Because this is the last photo, the share link will automatically be turned off.' : '')}
              endpoint={'/albums/' + album.id + '/photos/' + photo.id}
              heading="Delete this photo?" confirmLabel="Delete photo"
              restoreMessage="This cannot be undone."
              onDone={() => {
                if (editingPhotoId === photo.id) setEditingPhotoId('');
                onUpdated();
              }} />
          </div>
          {editingPhotoId === photo.id && <form className="form photo-edit-form" onSubmit={event => saveCaption(event, photo.id)}>
            <input value={caption} maxLength="160" placeholder="Add a caption" onChange={event => setCaption(event.target.value)} />
            <Notice>{captionError}</Notice>
            <div className="row">
              <button disabled={savingCaption}>{savingCaption ? 'Saving…' : 'Save'}</button>
              <button type="button" className="outline" disabled={savingCaption} onClick={() => setEditingPhotoId('')}>Cancel</button>
            </div>
          </form>}
        </>}
      </figure>)}
    </div>
    <dialog ref={dialog} className="photo-dialog" aria-label="Photo viewer" onKeyDown={event => {
      if (event.key === 'ArrowLeft') move(-1);
      if (event.key === 'ArrowRight') move(1);
    }}>
      <div className="photo-dialog-top"><span>{safeIndex + 1} of {photos.length}</span>
        <button type="button" className="outline" autoFocus onClick={() => dialog.current.close()}>Close</button></div>
      <img src={active.src} alt={active.alt} />
      <div className="photo-dialog-top">
        <button type="button" className="outline" disabled={photos.length < 2} onClick={() => move(-1)}>Previous</button>
        <p>{active.caption}</p>
        <button type="button" className="outline" disabled={photos.length < 2} onClick={() => move(1)}>Next</button>
      </div>
    </dialog>
  </>;
}

function AlbumTools({album, refresh, onDeleted}) {
  const [showShare, setShowShare] = useState(false);
  const [showPhoto, setShowPhoto] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [title, setTitle] = useState(album.title);
  const [description, setDescription] = useState(album.description || '');
  const [updatedCode, setUpdatedCode] = useState(undefined);
  useEffect(() => {
    setUpdatedCode(undefined);
  }, [album.shareCode]);
  const input = useRef(null);
  const photoInput = useRef(null);
  const path = '/albums/' + album.id;
  const remainingPhotos = Math.max(0, 36 - album.photos.length);
  const code = !album.photos.length ? '' : (updatedCode === undefined ? album.shareCode : updatedCode);
  const sharePath = code ? '#/shared-album/' + code : '';
  const shareURL = sharePath && new URL(sharePath, window.location.href).href;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);

  async function saveDetails(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await api(path, {method:'PATCH', body:{title, description}});
      setShowDetails(false);
      setStatus('Photo book details saved.');
      refresh();
    } catch (problem) {setError(problem.message);}
    finally {setBusy(false);}
  }

  async function savePhoto(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const photos = data.getAll('photos').filter(file => file instanceof File && file.size);
    if (!photos.length) {
      setError('Choose at least one photo.');
      return;
    }
    if (photos.length > remainingPhotos) {
      setError('This book has room for ' + remainingPhotos + ' more ' + (remainingPhotos === 1 ? 'photo.' : 'photos.') + ' Remove some files and try again.');
      return;
    }
    const fileLimit = import.meta.env.VITE_TIMECAPSULES_HOSTED === '1' ? 4 : 8;
    if (photos.some(file => file.size > fileLimit * 1024 * 1024)) {
      setError('Keep each photo under ' + fileLimit + ' MB.');
      return;
    }
    setBusy(true);
    setError('');
    let uploaded = 0;
    try {
      for (const [index, photo] of photos.entries()) {
        setStatus('Uploading photo ' + (index + 1) + ' of ' + photos.length + '…');
        const item = new FormData();
        item.append('photo', photo);
        item.append('caption', data.get('caption') || '');
        await post(path + '/photos', item);
        uploaded++;
      }
      setShowPhoto(false);
      setStatus(uploaded + (uploaded === 1 ? ' photo added.' : ' photos added.'));
      refresh();
    } catch (error) {
      if (photoInput.current) photoInput.current.value = '';
      setStatus('');
      setError(uploaded
        ? 'Added ' + uploaded + ' of ' + photos.length + ' photos. Choose the remaining photos and try again. ' + error.message
        : error.message);
      if (uploaded) refresh();
    }
    finally {setBusy(false);}
  }
  async function updateLink() {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      if (code) {
        await api(path + '/share', {method:'DELETE'});
        setUpdatedCode(null);
        setStatus('Link turned off.');
      } else {
        const result = await post(path + '/share');
        setUpdatedCode(result.shareCode);
      }
      refresh();
    } catch (error) {setError(error.message);}
    finally {setBusy(false);}
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(shareURL);
      setStatus('Link copied.');
    } catch {
      input.current?.select();
      setStatus('Select and copy the link above.');
    }
  }
  return <div className="album-tools">
    <div className="row">
      <button type="button" className="outline" aria-expanded={showDetails} onClick={() => {
        setTitle(album.title);
        setDescription(album.description || '');
        setError('');
        setShowDetails(!showDetails);
      }}>{showDetails ? 'Cancel edit' : 'Edit photo book'}</button>
      <button type="button" className="outline" disabled={!remainingPhotos || busy} aria-expanded={showPhoto} onClick={() => setShowPhoto(!showPhoto)}>Add photos</button>
      <button type="button" aria-expanded={showShare} onClick={() => setShowShare(!showShare)}>Share photo book</button>
      <ConfirmAction itemName={album.title} description="This photo book and its photos will be moved to Recently deleted."
        endpoint={path} onDone={onDeleted} />
    </div>
    {showDetails && <form className="panel form" onSubmit={saveDetails}>
      <label>Photo book title<input value={title} onChange={event => setTitle(event.target.value)} required maxLength="72" /></label>
      <label>Description <span className="muted">Optional</span><textarea value={description} onChange={event => setDescription(event.target.value)} maxLength="240" rows="3" /></label>
      <div className="row"><button disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        <button type="button" className="outline" disabled={busy} onClick={() => setShowDetails(false)}>Cancel</button></div>
    </form>}
    {showPhoto && <form className="panel form" onSubmit={savePhoto}>
      <label>Photos<input ref={photoInput} name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple required disabled={!remainingPhotos || busy} /></label>
      <p className="muted">Choose several at once. {remainingPhotos} {remainingPhotos === 1 ? 'spot' : 'spots'} left in this book.</p>
      <label>Caption <span className="muted">Optional</span><input name="caption" maxLength="160" /></label>
      {code && <p className="muted">People with the current link will see this photo.</p>}
      <div><button disabled={busy || !remainingPhotos}>{busy ? 'Uploading…' : 'Save photos'}</button></div>
    </form>}
    {showShare && <section className="panel form" aria-label="Sharing">
      <p>Anyone with the link can open the photo book without signing in.</p>
      {local && <p className="muted">This local demo link opens on this computer. Sharing with people on other devices needs a hosted site.</p>}
      {shareURL && <label>Share link<input ref={input} value={shareURL} readOnly onFocus={event => event.target.select()} /></label>}
      <div className="row">
        {shareURL && <>
          <button type="button" onClick={copy}>Copy link</button>
          <a className="button outline" href={sharePath} target="_blank" rel="noreferrer">Open link</a>
        </>}
        <button type="button" className={code ? 'outline' : ''} disabled={busy || !album.photos.length} onClick={updateLink}>
          {code ? 'Turn off link' : 'Generate link'}
        </button>
      </div>
    </section>}
    <Notice>{error}</Notice>
    {status && <p role="status" className="muted">{status}</p>}
  </div>;
}

export function PhotoBook({mode = 'owner'}) {
  const {id, code} = useParams();
  const navigate = useNavigate();
  const {workspace} = useWorkspace();
  const path = mode === 'example' ? '/album-example' : mode === 'shared' ? '/shared-albums/' + code : '/albums/' + id;
  const {data: album, error, refresh} = useAlbumRequest(path);
  const [hasSampleCopy, setHasSampleCopy] = useState(false);
  useEffect(() => {
    if (mode !== 'example' || workspace?.user.id !== 'sara') {
      setHasSampleCopy(false);
      return;
    }
    const cancel = new AbortController();
    api('/albums/lisbon-weekend', {signal: cancel.signal})
      .then(() => setHasSampleCopy(true))
      .catch(problem => {if (problem.name !== 'AbortError') setHasSampleCopy(false);});
    return () => cancel.abort();
  }, [mode, workspace?.user.id]);
  const layout = <div className="album-page">
    {mode === 'owner' && <Link className="back" to="/books">← My books</Link>}
    <Notice>{error}</Notice>
    {!album && !error && <p role="status">Opening photo book…</p>}
    {album && <>
      <header className="album-heading">
        {album.sample && <p className="eyebrow">Sample photo book</p>}
        <h1>{album.title}</h1>
        {album.description && <p>{album.description}</p>}
        {mode === 'example' && workspace?.user.id === 'sara' && hasSampleCopy && <Link to="/album/lisbon-weekend">Open your copy</Link>}
      </header>
      {mode === 'owner' && <AlbumTools key={album.id} album={album} refresh={refresh}
        onDeleted={() => navigate('/books', {replace:true})} />}
      <Gallery key={album.id} album={album} canManage={mode === 'owner'} onUpdated={refresh} />
    </>}
  </div>;
  if (mode === 'owner') return layout;
  if (mode === 'example') return <main className="page">{layout}</main>;
  return <>
    <header className="top"><div className="top-inner"><Brand /></div></header>
    <main className="page">{layout}</main>
  </>;
}
