import {randomBytes, scryptSync, timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';

export const demoAccounts = [
  ['sara', 'Sara'], ['omar', 'Omar'], ['lina', 'Lina'], ['mariam', 'Mariam'],
].map(([id, name]) => ({_id:id, name, email:id + '@timecapsules.test'}));

const timezone = process.env.APP_TIME_ZONE || 'Asia/Shanghai';
const calendar = new Intl.DateTimeFormat('en-CA', {
  timeZone:timezone, year:'numeric', month:'2-digit', day:'2-digit',
});
export function dateKey(date = new Date()) {
  const fields = Object.fromEntries(calendar.formatToParts(date).map(part => [part.type, part.value]));
  return fields.year + '-' + fields.month + '-' + fields.day;
}
export function sealed(envelope) { return !!envelope.date && envelope.date > dateKey(); }

function passwordHash(password, salt) { return scryptSync(password, salt, 32); }
export function validPassword(account, password) {
  if (!account || typeof password !== 'string' || password.length > 128) return false;
  return timingSafeEqual(Buffer.from(account.hash, 'hex'), passwordHash(password, account.salt));
}

export async function seed(db) {
  await Promise.all([
    db.collection('users').createIndex({email:1},{unique:true}),
    db.collection('sessions').createIndex({expires:1},{expireAfterSeconds:0}),
    db.collection('books').createIndex({organizationId:1}),
  ]);
  const later = new Date(Date.now() + 10 * 86400000);
  const group = (id, authorId, body) => ({id,authorId,audience:'group',body,media:[]});
  const privateNote = (id, authorId, body) => ({id,authorId,audience:'private',body,media:[]});
  await Promise.all(demoAccounts.map(account => {
    const salt = randomBytes(16).toString('hex');
    return db.collection('users').updateOne({_id:account._id},{$setOnInsert:{
      ...account, salt, hash:passwordHash('capsule',salt).toString('hex'),
    }},{upsert:true});
  }));
  const organizations = [
    {_id:'family',name:'The family',ownerId:'omar',members:['omar','sara','lina','mariam']},
    {_id:'friends',name:'Friday friends',ownerId:'sara',members:['sara','lina','omar']},
  ];
  const books = [
    {_id:'home',organizationId:'family',title:'A little piece of home',ownerId:'omar',recipientId:'sara',contributors:['lina','mariam'],shared:true,envelopes:[
      {id:'miss',authorId:'omar',title:'Open when you miss home',date:'',messages:[
        group('home-miss-omar','omar','Remember the breakfast when everyone wanted to be in charge of the toast? We still laugh about it.'),
        privateNote('home-miss-mariam','mariam','I left an old family photo in the inside pocket of your suitcase.'),
      ]},
      {id:'birthday',authorId:'omar',title:'Open on your birthday',date:dateKey(later),messages:[
        group('home-birthday-lina','lina','Happy birthday, Sara. I hope you find a good place for cake.'),
      ]},
    ]},
    {_id:'trip',organizationId:'friends',title:'Before the next trip',ownerId:'sara',recipientId:'omar',contributors:['lina'],shared:false,envelopes:[
      {id:'laugh',authorId:'sara',title:'Open when you need a laugh',date:'',messages:[
        group('trip-laugh-sara','sara','We still have the map you insisted was upside down. You were right.'),
      ]},
      {id:'trip-birthday',authorId:'sara',title:'Open on your birthday',date:dateKey(later),messages:[]},
    ]},
    {_id:'week',organizationId:'family',title:'Your first week away',ownerId:'omar',recipientId:'lina',contributors:['sara','mariam'],shared:false,envelopes:[
      {id:'evening',authorId:'omar',title:'Open on your first quiet evening',date:'',messages:[
        privateNote('week-evening-sara','sara','The first quiet evening felt strange for me too. Call me and we can make tea together.'),
      ]},
    ]},
  ];
  await Promise.all([
    ...organizations.map(item=>db.collection('organizations').updateOne({_id:item._id},{$setOnInsert:item},{upsert:true})),
    ...books.map(item=>db.collection('books').updateOne({_id:item._id},{$setOnInsert:item},{upsert:true})),
  ]);
  const legacyBooks = await db.collection('books').find({
    $or: [
      {'envelopes.messages': {$elemMatch: {id: {$exists: false}}}},
      {envelopes: {$elemMatch: {authorId: {$exists: false}}}},
    ],
  }).toArray();
  for (const book of legacyBooks) {
    let changed = false;
    const envelopes = book.envelopes.map(envelope => {
      let envChanged = false;
      const authorId = envelope.authorId || book.ownerId;
      if (!envelope.authorId) envChanged = true;
      const messages = envelope.messages.map((message, index) => {
        if (message.id) return message;
        envChanged = true;
        return {id: envelope.id + '-msg-' + (index + 1), ...message};
      });
      if (!envChanged) return envelope;
      changed = true;
      return {...envelope, authorId, messages};
    });
    if (changed) {
      await db.collection('books').updateOne({_id: book._id}, {$set: {envelopes}});
    }
  }
  const birthdayNote = {
    id: 'trip-birthday-greeting',
    authorId: 'sara',
    audience: 'group',
    body: 'Happy birthday, Omar! Save me a slice of cake. Here’s a little birthday music from me.',
    media: [{id: 'trip-birthday-song', kind: 'voice', caption: 'Happy Birthday (instrumental)'}],
  };
  const birthdayEnvelope = {id: 'trip-birthday', 'messages.id': {$ne: birthdayNote.id}};
  const unseededBirthday = {_id: 'trip', envelopes: {$elemMatch: birthdayEnvelope}};
  if (await db.collection('books').findOne(unseededBirthday, {projection: {_id: 1}})) {
    const bytes = await readFile(new URL('./media/happy-birthday.wav', import.meta.url));
    await db.collection('attachments').updateOne({_id: 'trip-birthday-song'}, {$setOnInsert: {
      bookId: 'trip', envelopeId: 'trip-birthday', messageId: birthdayNote.id,
      kind: 'voice', type: 'audio/wav', bytes,
    }}, {upsert: true});
    await db.collection('books').updateOne(unseededBirthday, {$push: {'envelopes.$.messages': birthdayNote}});
  }
}

export function publicAccount(account) { return {id:account._id,name:account.name,email:account.email}; }
export const canAccess = (book, userId) =>
  book.ownerId === userId || book.contributors.includes(userId) || (book.shared && book.recipientId === userId);
export const canOrganize = (book, userId) => book.ownerId === userId;
export const canEdit = (book, userId) => book.ownerId === userId || (!book.shared && book.contributors.includes(userId));
export const canContribute = (book, userId) =>
  book.recipientId !== userId && (book.ownerId === userId || (!book.shared && book.contributors.includes(userId)));
export const canEditEnvelope = (book, envelope, userId) =>
  book.recipientId !== userId && (book.ownerId === userId || (!book.shared && envelope.authorId === userId));
export const canEditMessage = (book, message, userId) =>
  book.recipientId !== userId && message.authorId === userId && (book.ownerId === userId || !book.shared);
export const canDeleteMessage = (book, message, userId) =>
  book.recipientId !== userId && (
    (book.ownerId === userId && (message.authorId === userId || message.audience === 'group'))
    || (!book.shared && message.authorId === userId)
  );
export const canRead = (book, envelope, message, userId) =>
  book.recipientId === userId ? book.shared && !sealed(envelope) : message.authorId === userId || message.audience === 'group';
export function summarize(book, userId) {
  const activeEnvelopes = book.envelopes.filter(envelope => !envelope.deletedAt);
  const written = activeEnvelopes.flatMap(envelope => envelope.messages).filter(message => message.authorId === userId).length;
  const envelopesCreated = activeEnvelopes.filter(envelope => (envelope.authorId || book.ownerId) === userId).length;
  const edited = Array.isArray(book.editedBy) && book.editedBy.includes(userId);
  const contributed = book.recipientId !== userId
    && (book.ownerId === userId || book.contributors.includes(userId) || written > 0 || envelopesCreated > 0 || edited);
  return {
    id:book._id,title:book.title,organizationId:book.organizationId,ownerId:book.ownerId,
    recipientId:book.recipientId,contributors:book.contributors,shared:book.shared,
    envelopeCount:activeEnvelopes.length,written,envelopesCreated,edited,contributed,
  };
}
export function bookDetails(book,userId,preview=false) {
  const recipientView = preview || book.recipientId === userId;
  return {
    ...summarize(book,userId), canOrganize:canOrganize(book,userId), canEdit:canEdit(book,userId), canContribute:canContribute(book,userId),
    envelopes:book.envelopes.filter(envelope=>!envelope.deletedAt).map(envelope=>{
      const locked = recipientView && sealed(envelope);
      return {
        id:envelope.id,authorId:envelope.authorId || book.ownerId,title:envelope.title,date:envelope.date,locked,
        canEdit:!recipientView && canEditEnvelope(book,envelope,userId),
        messages:locked ? [] : envelope.messages.map(message => {
          const safe = {id:message.id,authorId:message.authorId,audience:message.audience};
          return canRead(book,envelope,message,userId)
            ? {...safe,body:message.body,media:message.media,
              canEdit:!recipientView && canEditMessage(book,message,userId),
              canDelete:!recipientView && canDeleteMessage(book,message,userId)}
            : {...safe,hidden:true,canEdit:false,canDelete:false};
        }),
      };
    }),
  };
}
