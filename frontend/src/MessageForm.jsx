import {useEffect, useRef, useState} from 'react';
import {api, Notice, post} from './workspace';

const hosted = import.meta.env.VITE_TIMECAPSULES_HOSTED === '1';
const megabyte = 1024 * 1024;
const photoTypes = 'image/jpeg,image/png,image/webp,image/gif';
const voiceTypes = 'audio/aac,audio/flac,audio/mp3,audio/mp4,audio/mpeg,audio/ogg,audio/vnd.wave,audio/wav,audio/webm,audio/x-m4a,audio/x-mpeg,audio/x-wav';

function usePreview(file) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!file) {setUrl(''); return;}
    const url = URL.createObjectURL(file);
    setUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return url;
}

export function useMessageAttachments(setError) {
  const [photo, setPhoto] = useState(null);
  const [voice, setVoice] = useState(null);
  const [recording, setRecording] = useState(false);
  const [permission, setPermission] = useState(false);
  const recorder = useRef(null);
  const mounted = useRef(true);
  const photoUrl = usePreview(photo);
  const voiceUrl = usePreview(voice);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const running = recorder.current;
      if (running?.state === 'recording') running.stop();
      running?.stream.getTracks().forEach(track => track.stop());
    };
  }, []);
  async function record() {
    if (recording) {
      if (recorder.current?.state === 'recording') recorder.current.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError('This browser cannot record audio. You can upload a voice note instead.');
      return;
    }
    setPermission(true);
    setError('');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio: true});
      if (!mounted.current) {stream.getTracks().forEach(track => track.stop()); return;}
      const mimeType = ['audio/webm', 'audio/ogg', 'audio/mp4'].find(type => MediaRecorder.isTypeSupported(type));
      const active = new MediaRecorder(stream, mimeType ? {mimeType} : undefined);
      recorder.current = active;
      const chunks = [];
      active.addEventListener('dataavailable', event => {if (event.data.size) chunks.push(event.data);});
      const timer = setTimeout(() => {if (active.state === 'recording') active.stop();}, 60000);
      active.addEventListener('stop', () => {
        clearTimeout(timer);
        stream.getTracks().forEach(track => track.stop());
        if (!mounted.current) return;
        const type = (active.mimeType || chunks[0]?.type || 'audio/webm').split(';')[0];
        const extension = type === 'audio/mp4' ? 'm4a' : type.split('/')[1];
        if (chunks.length) setVoice(new File(chunks, 'voice-note.' + extension, {type}));
        setRecording(false);
      });
      active.start();
      setRecording(true);
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      if (mounted.current) setError('Could not start the microphone. Check permission or upload an audio file.');
    } finally {
      if (mounted.current) setPermission(false);
    }
  }
  function selectFile(event, setFile, limit) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return false;
    if (file.size > limit * megabyte) {
      setError('Choose a file under ' + limit + ' MB.');
      return false;
    }
    setError('');
    setFile(file);
    return true;
  }
  function reset() {
    setPhoto(null);
    setVoice(null);
  }
  function appendTo(data) {
    if (hosted && (photo?.size ?? 0) + (voice?.size ?? 0) > 4 * megabyte) {
      return 'Keep the photo and voice note under 4 MB combined.';
    }
    if (photo) data.set('photo', photo);
    if (voice) data.set('voice', voice);
    return '';
  }
  return {photo, setPhoto, voice, setVoice, recording, permission, photoUrl, voiceUrl, record, selectFile, reset, appendTo};
}

export function MessageFields({attachments, busy, rows = 4, label = 'Message', hint = '', placeholder = ''}) {
  const {photo, setPhoto, voice, setVoice, recording, permission, photoUrl, voiceUrl, record, selectFile} = attachments;
  return <>
    <label>{label}{hint && <> <span className="muted">{hint}</span></>}<textarea name="body" rows={rows} maxLength="1000" placeholder={placeholder} /></label>
    <label>Who can read it?<select name="audience">
      <option value="group">Book members and recipient</option>
      <option value="private">Only me and the recipient</option>
    </select></label>
    <div className="attachment-fields">
      <div>
        <label>Photo<input type="file" accept={photoTypes} onChange={event => selectFile(event, setPhoto, hosted ? 4 : 10)} /></label>
        {photo && <div className="attachment-preview">
          {photoUrl && <img src={photoUrl} alt="Selected photo" />}
          <button type="button" className="text-button" onClick={() => setPhoto(null)}>Remove photo</button>
          <label>Photo description<input name="caption" maxLength="180" /></label>
        </div>}
      </div>
      <div>
        <label>Voice note<input type="file" accept={voiceTypes} disabled={recording} onChange={event => selectFile(event, setVoice, hosted ? 4 : 15)} /></label>
        <button type="button" className="outline record" disabled={permission || busy} onClick={record}>
          {recording ? 'Stop recording' : permission ? 'Waiting for permission…' : 'Record voice note'}
        </button>
        {recording && <p className="muted" role="status">Recording for up to 60 seconds.</p>}
        {voice && <div className="attachment-preview">
          {voiceUrl && <audio controls src={voiceUrl} aria-label="Voice note preview" />}
          <button type="button" className="text-button" onClick={() => setVoice(null)}>Remove voice note</button>
        </div>}
      </div>
    </div>
  </>;
}

export function MessageEditForm({path, note, onSaved, onCancel}) {
  const existingPhoto = note.media.find(asset => asset.kind === 'photo');
  const existingVoice = note.media.find(asset => asset.kind === 'voice');
  const [body, setBody] = useState(note.body || '');
  const [audience, setAudience] = useState(note.audience || 'group');
  const [caption, setCaption] = useState(existingPhoto?.caption || '');
  const [removePhoto, setRemovePhoto] = useState(false);
  const [removeVoice, setRemoveVoice] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const attachments = useMessageAttachments(setError);
  async function submit(event) {
    event.preventDefault();
    if (attachments.recording || attachments.permission) return;
    const data = new FormData();
    data.set('body', body);
    data.set('audience', audience);
    if (attachments.photo || (existingPhoto && !removePhoto)) data.set('caption', caption);
    if (removePhoto && !attachments.photo) data.set('removePhoto', '1');
    if (removeVoice && !attachments.voice) data.set('removeVoice', '1');
    const sizeError = attachments.appendTo(data);
    if (sizeError) {
      setError(sizeError);
      return;
    }
    setError('');
    setBusy(true);
    try {
      await api(path, {method: 'PATCH', body: data});
      onSaved();
    } catch (problem) {setError(problem.message);}
    finally {setBusy(false);}
  }
  return <form className="form write-form" onSubmit={submit}>
    <h3>Edit message</h3>
    <label>Message<textarea rows="4" maxLength="1000" value={body} onChange={event => setBody(event.target.value)} /></label>
    <label>Who can read it?<select value={audience} onChange={event => setAudience(event.target.value)}>
      <option value="group">Book members and recipient</option>
      <option value="private">Only me and the recipient</option>
    </select></label>
    <div className="attachment-fields">
      <div>
        <label>Photo<input type="file" accept={photoTypes} onChange={event => {
          if (attachments.selectFile(event, attachments.setPhoto, hosted ? 4 : 10)) setRemovePhoto(false);
        }} /></label>
        {attachments.photo ? <div className="attachment-preview">
          {attachments.photoUrl && <img src={attachments.photoUrl} alt="Selected photo" />}
          <button type="button" className="text-button" onClick={() => {
            attachments.setPhoto(null);
            setCaption(existingPhoto && !removePhoto ? (existingPhoto.caption || '') : '');
          }}>{existingPhoto && !removePhoto ? 'Discard new photo' : 'Remove photo'}</button>
          <label>Photo description<input maxLength="180" value={caption} onChange={event => setCaption(event.target.value)} /></label>
        </div> : existingPhoto && !removePhoto && <div className="attachment-preview">
          <img src={'/api/media/' + existingPhoto.id} alt={caption || 'Attached photo'} />
          <button type="button" className="text-button" onClick={() => {
            setRemovePhoto(true);
            setCaption('');
          }}>Remove photo</button>
          <label>Photo description<input maxLength="180" value={caption} onChange={event => setCaption(event.target.value)} /></label>
        </div>}
      </div>
      <div>
        <label>Voice note<input type="file" accept={voiceTypes} disabled={attachments.recording} onChange={event => {
          if (attachments.selectFile(event, attachments.setVoice, hosted ? 4 : 15)) setRemoveVoice(false);
        }} /></label>
        <button type="button" className="outline record" disabled={attachments.permission || busy} onClick={attachments.record}>
          {attachments.recording ? 'Stop recording' : attachments.permission ? 'Waiting for permission…' : 'Record voice note'}
        </button>
        {attachments.recording && <p className="muted" role="status">Recording for up to 60 seconds.</p>}
        {attachments.voice ? <div className="attachment-preview">
          {attachments.voiceUrl && <audio controls src={attachments.voiceUrl} aria-label="Voice note preview" />}
          <button type="button" className="text-button" onClick={() => attachments.setVoice(null)}>
            {existingVoice && !removeVoice ? 'Discard new voice note' : 'Remove voice note'}
          </button>
        </div> : existingVoice && !removeVoice && <div className="attachment-preview">
          <audio controls src={'/api/media/' + existingVoice.id} aria-label="Voice note preview" />
          <button type="button" className="text-button" onClick={() => setRemoveVoice(true)}>Remove voice note</button>
        </div>}
      </div>
    </div>
    <Notice>{error}</Notice>
    <div className="row"><button disabled={busy || attachments.recording || attachments.permission}>{busy ? 'Saving…' : 'Save changes'}</button>
      <button type="button" className="outline" disabled={busy} onClick={onCancel}>Cancel</button></div>
  </form>;
}

export function MessageForm({path, onSaved, onCancel}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const attachments = useMessageAttachments(setError);
  async function submit(event) {
    event.preventDefault();
    if (attachments.recording || attachments.permission) return;
    const data = new FormData(event.currentTarget);
    const sizeError = attachments.appendTo(data);
    if (sizeError) {
      setError(sizeError);
      return;
    }
    setError('');
    setBusy(true);
    try {
      await post(path, data);
      onSaved();
    } catch (problem) {setError(problem.message);}
    finally {setBusy(false);}
  }
  return <form className="form write-form" onSubmit={submit}>
    <h3>Write a message</h3>
    <MessageFields attachments={attachments} busy={busy} />
    <Notice>{error}</Notice>
    <div className="row"><button disabled={busy || attachments.recording || attachments.permission}>{busy ? 'Saving…' : 'Save message'}</button>
      <button type="button" className="outline" disabled={busy} onClick={onCancel}>Cancel</button></div>
  </form>;
}
