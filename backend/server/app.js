import express from 'express';
import multer from 'multer';
import {MongoClient} from 'mongodb';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {albumRoutes} from './albums.js';
import {seed, demoAccounts, dateKey, validPassword, publicAccount, canAccess,
  canOrganize, canEdit, canEditEnvelope, canContribute, canEditMessage, canDeleteMessage, canRead, summarize, bookDetails} from './model.js';

export async function connectTimeCapsules(uri, {hosted=false, database} = {}) {
  const client = new MongoClient(uri,{serverSelectionTimeoutMS:5000,...(hosted?{maxPoolSize:5}:{})});
  try {
    await client.connect();
    const db = client.db(database);
    await seed(db);
    return {app:await createApp(db,hosted),client};
  } catch (error) {
    await client.close();
    throw error;
  }
}

async function createApp(db, hosted) {
  const users=db.collection('users'), sessions=db.collection('sessions'), organizations=db.collection('organizations'),
    books=db.collection('books'), attachments=db.collection('attachments'), albums=db.collection('albums'),
    albumPhotos=db.collection('albumPhotos');
  const app=express();
  const cookie='tc_sid';
  const secure=hosted&&process.env.VERCEL_ENV!=='development';
  const cookieOptions={httpOnly:true,sameSite:'strict',secure,path:'/'};
  const sessionLifetime=7*86400000;
  const hash=value=>createHash('sha256').update(value).digest('hex');
  const sessionToken=req=>req.get('cookie')?.match(/(?:^|;\s*)tc_sid=([a-f0-9]{64})(?:;|$)/)?.[1];
  const isValidId=value=>typeof value==='string'&&/^[a-z0-9-]{1,60}$/i.test(value);
  const bad=(message,status=400)=>Object.assign(new Error(message),{status});
  function string(value,label,max,required=true){
    if(value==null&&!required)return '';
    if(typeof value!=='string')throw bad('Enter '+label+'.');
    const trimmed=value.trim();
    if((required&&!trimmed)||trimmed.length>max)throw bad('Enter '+label+' of '+(required?'1 to ':'up to ')+max+' characters.');
    return trimmed;
  }
  function ids(value){
    if(value==null)return [];
    if(!Array.isArray(value)||value.some(id=>!isValidId(id)))throw bad('Choose valid demo accounts.');
    return [...new Set(value)];
  }
  function validDate(date) {
    if (!date) return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed=new Date(date+'T00:00:00Z');
    return Number.isFinite(parsed.valueOf())&&parsed.toISOString().slice(0,10)===date&&date>=dateKey();
  }
  const hostedUploadLimit=4*1024*1024;
  const uploadFields=[{name:'photo',maxCount:1},{name:'voice',maxCount:1}];
  const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:hosted?hostedUploadLimit:15*1024*1024,files:2,fields:3,fieldSize:8192}})
    .fields(uploadFields);
  const envelopeUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:hosted?hostedUploadLimit:15*1024*1024,files:2,fields:6,fieldSize:8192}})
    .fields(uploadFields);
  const maybeUpload=(req,res,next)=>req.is('multipart/form-data')?envelopeUpload(req,res,next):next();
  const photoTypes=new Set(['image/jpeg','image/png','image/webp','image/gif']);
  const audioTypes=new Set(['audio/aac','audio/flac','audio/mp3','audio/mp4','audio/mpeg','audio/ogg','audio/vnd.wave','audio/wav','audio/webm','audio/x-m4a','audio/x-mpeg','audio/x-wav']);
  function prepareMessage(req,{bookId,envelopeId,optional=false}){
    const body=string(req.body?.body,'a message',1000,false);
    const files=[['photo',req.files?.photo?.[0]],['voice',req.files?.voice?.[0]]].filter(([,file])=>file);
    if(!files.length&&!body){
      if(optional)return null;
      throw bad('Write a message or add an attachment.');
    }
    const audience=req.body?.audience??(optional?'group':undefined);
    if(!['group','private'].includes(audience))throw bad('Choose who can read the message.');
    if(hosted&&files.reduce((bytes,[,file])=>bytes+file.size,0)>hostedUploadLimit){
      throw bad('Keep the photo and voice note under 4 MB combined.',413);
    }
    const id=randomUUID();
    const media=files.map(([kind,file])=>{
      const types=kind==='photo'?photoTypes:audioTypes;
      if(!types.has(file.mimetype)||!file.size||(kind==='photo'&&file.size>10*1024*1024))throw bad('Choose a supported image or audio file within the size limit.');
      return {_id:randomUUID(),bookId,envelopeId,messageId:id,
        kind,type:file.mimetype,bytes:file.buffer,caption:kind==='photo'?string(req.body?.caption,'a photo description',180,false):''};
    });
    const note={id,authorId:req.user._id,body,audience,media:media.map(asset=>({id:asset._id,kind:asset.kind,caption:asset.caption}))};
    return {note,media};
  }

  app.disable('x-powered-by');
  app.use('/api',(req,res,next)=>{
    res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    const origin=req.get('origin');
    const protocol=secure?'https':'http';
    if(!['GET','HEAD','OPTIONS'].includes(req.method)&&origin&&origin!==protocol+'://'+req.get('host')) {
      return next(bad('Request origin does not match this app.',403));
    }
    next();
  });
  app.use(express.json({limit:'32kb'}));
  app.get('/api/health',async(_req,res)=>{
    await db.command({ping:1});
    res.json({status:'ok',database:'MongoDB'});
  });
  app.get('/api/demo-accounts',(_req,res)=>res.json(demoAccounts.map(publicAccount)));
  app.post('/api/login',async(req,res)=>{
    const email=string(req.body?.email,'an email',120).toLowerCase();
    const account=await users.findOne({email});
    if(!validPassword(account,req.body?.password))throw bad('The email or password does not match a demo account.',401);
    const old=sessionToken(req);
    if(old)await sessions.deleteOne({_id:hash(old)});
    const token=randomBytes(32).toString('hex');
    await sessions.insertOne({_id:hash(token),userId:account._id,expires:new Date(Date.now()+sessionLifetime)});
    res.cookie(cookie,token,{...cookieOptions,maxAge:sessionLifetime}).json(publicAccount(account));
  });
  app.post('/api/logout',async(req,res)=>{
    const token=sessionToken(req);
    if(token)await sessions.deleteOne({_id:hash(token)});
    res.clearCookie(cookie,cookieOptions).sendStatus(204);
  });
  const registerOwnerAlbums = await albumRoutes(app, db, bad, string, hosted ? hostedUploadLimit : undefined);
  app.use('/api',async(req,res,next)=>{
    const token=sessionToken(req);
    const session=token&&await sessions.findOne({_id:hash(token),expires:{$gt:new Date()}});
    req.user=session&&await users.findOne({_id:session.userId});
    if(!req.user)throw bad('Sign in to continue.',401);
    next();
  });
  registerOwnerAlbums();

  async function organizationFor(id,userId){
    const item=isValidId(id)&&await organizations.findOne({_id:id,members:userId});
    if(!item)throw bad('Organization not found.',404);
    return item;
  }
  async function organizationExists(id){
    const item=isValidId(id)&&await organizations.findOne({_id:id});
    if(!item)throw bad('Organization not found.',404);
    return item;
  }
  async function bookFor(id,userId){
    const item=isValidId(id)&&await books.findOne({_id:id});
    if(!item||item.deletedAt||!canAccess(item,userId))throw bad('Book not found.',404);
    return item;
  }
  function requireEdit(item,userId){
    if(!canEdit(item,userId))throw bad('You do not have permission to edit this book.',403);
  }
  async function safeAccountIds(values){
    const selected=ids(values);
    const known=await users.countDocuments({_id:{$in:selected}});
    if(known!==selected.length)throw bad('Choose existing demo accounts.');
    return selected;
  }
  app.get('/api/trash',async(req,res)=>{
    const userId=req.user._id;
    const editor={$or:[{ownerId:userId},{contributors:userId}]};
    const deletedBooks=await books.find({deletedAt:{$type:'date'},ownerId:userId}).sort({deletedAt:-1}).toArray();
    const deletedAlbums=await albums.find({ownerId:userId,deletedAt:{$type:'date'}}).sort({deletedAt:-1}).toArray();
    const activeBooks=await books.find({deletedAt:{$exists:false},...editor,
      envelopes:{$elemMatch:{deletedAt:{$type:'date'}}}}).toArray();
    const deletedEnvelopes=activeBooks.flatMap(book=>book.envelopes
      .filter(envelope=>envelope.deletedAt&&(book.ownerId===userId||(!book.shared&&envelope.authorId===userId)))
      .map(envelope=>({id:envelope.id,title:envelope.title,bookId:book._id,bookTitle:book.title,deletedAt:envelope.deletedAt})))
      .sort((a,b)=>new Date(b.deletedAt)-new Date(a.deletedAt));
    res.json({books:deletedBooks.map(book=>({id:book._id,title:book.title,deletedAt:book.deletedAt})),
      envelopes:deletedEnvelopes,albums:deletedAlbums.map(album=>({id:album._id,title:album.title,deletedAt:album.deletedAt}))});
  });
  app.post('/api/trash/albums/:id/restore',async(req,res)=>{
    const item=await albums.findOne({_id:req.params.id,ownerId:req.user._id,deletedAt:{$type:'date'}});
    if(!item)throw bad('Deleted photo book not found.',404);
    await albums.updateOne({_id:item._id,ownerId:req.user._id},{$unset:{deletedAt:'',deletedBy:''}});
    res.sendStatus(204);
  });
  app.delete('/api/trash/albums/:id',async(req,res)=>{
    const item=await albums.findOne({_id:req.params.id,ownerId:req.user._id,deletedAt:{$type:'date'}});
    if(!item)throw bad('Deleted photo book not found.',404);
    await albums.deleteOne({_id:item._id,ownerId:req.user._id});
    await albumPhotos.deleteMany({albumId:item._id});
    res.sendStatus(204);
  });
  app.post('/api/trash/books/:id/restore',async(req,res)=>{
    const userId=req.user._id;
    const item=await books.findOne({_id:req.params.id,deletedAt:{$type:'date'},ownerId:userId});
    if(!item)throw bad('Deleted book not found.',404);
    await books.updateOne({_id:item._id},{$unset:{deletedAt:'',deletedBy:''}});
    res.sendStatus(204);
  });
  app.delete('/api/trash/books/:id',async(req,res)=>{
    const item=await books.findOne({_id:req.params.id,deletedAt:{$type:'date'},ownerId:req.user._id});
    if(!item)throw bad('Deleted book not found.',404);
    await books.deleteOne({_id:item._id,ownerId:req.user._id});
    await attachments.deleteMany({bookId:item._id});
    res.sendStatus(204);
  });
  app.post('/api/trash/books/:bookId/envelopes/:envelopeId/restore',async(req,res)=>{
    const userId=req.user._id;
    const item=await books.findOne({_id:req.params.bookId,deletedAt:{$exists:false},
      $or:[{ownerId:userId},{contributors:userId}]});
    if(!item)throw bad('Book not found.',404);
    const target=item.envelopes.find(envelope=>envelope.id===req.params.envelopeId&&envelope.deletedAt);
    if(!target)throw bad('Deleted envelope not found.',404);
    if(item.ownerId!==userId&&(item.shared||target.authorId!==userId)){
      throw bad('You do not have permission to restore this envelope.',403);
    }
    const updated=await books.updateOne(
      {_id:item._id,deletedAt:{$exists:false},...(item.ownerId===userId?{}:{shared:false})},
      {$unset:{'envelopes.$[entry].deletedAt':'','envelopes.$[entry].deletedBy':''}},
      {arrayFilters:[{'entry.id':req.params.envelopeId,'entry.deletedAt':{$exists:true}}]},
    );
    if(!updated.matchedCount)throw bad('This book has already been shared.',409);
    res.sendStatus(204);
  });
  app.delete('/api/trash/books/:bookId/envelopes/:envelopeId',async(req,res)=>{
    const userId=req.user._id;
    const item=await books.findOne({_id:req.params.bookId,deletedAt:{$exists:false},
      $or:[{ownerId:userId},{contributors:userId}]});
    if(!item)throw bad('Book not found.',404);
    const target=item.envelopes.find(envelope=>envelope.id===req.params.envelopeId&&envelope.deletedAt);
    if(!target)throw bad('Deleted envelope not found.',404);
    if(item.ownerId!==userId&&(item.shared||target.authorId!==userId)){
      throw bad('You do not have permission to delete this envelope.',403);
    }
    const updated=await books.updateOne(
      {_id:item._id,deletedAt:{$exists:false},...(item.ownerId===userId?{}:{shared:false})},
      {$pull:{envelopes:{id:req.params.envelopeId,deletedAt:{$exists:true}}}},
    );
    if(!updated.matchedCount)throw bad('This book has already been shared.',409);
    await attachments.deleteMany({bookId:item._id,envelopeId:req.params.envelopeId});
    res.sendStatus(204);
  });
  app.get('/api/workspace',async(req,res)=>{
    const id=req.user._id;
    const groups=await organizations.find({members:id}).toArray();
    const owned=await books.find({deletedAt:{$exists:false},
      $or:[{ownerId:id},{contributors:id},{recipientId:id,shared:true}]}).toArray();
    const bookOrgIds=[...new Set(owned.map(item=>item.organizationId))];
    const bookOrgs=bookOrgIds.length
      ?await organizations.find({_id:{$in:bookOrgIds}},{projection:{name:1}}).toArray()
      :[];
    const orgNames=Object.fromEntries(bookOrgs.map(item=>[item._id,item.name]));
    res.json({
      user:publicAccount(req.user),people:demoAccounts.map(publicAccount),today:dateKey(),
      organizations:groups.map(item=>({id:item._id,name:item.name,ownerId:item.ownerId,members:item.members})),
      books:owned.map(item=>({...summarize(item,id),organizationName:orgNames[item.organizationId]||item.organizationName||''})),
    });
  });
  app.post('/api/organizations',async(req,res)=>{
    const ownerId=req.user._id;
    const item={_id:randomUUID(),name:string(req.body?.name,'an organization name',60),ownerId,
      members:[...new Set([ownerId,...await safeAccountIds(req.body?.members)])]};
    await organizations.insertOne(item);
    res.status(201).json({id:item._id});
  });
  app.patch('/api/organizations/:id',async(req,res)=>{
    const group=await organizationFor(req.params.id,req.user._id);
    if(group.ownerId!==req.user._id)throw bad('Only the organization owner can edit it.',403);
    const name=string(req.body?.name,'an organization name',60);
    await organizations.updateOne({_id:group._id},{$set:{name}});
    res.sendStatus(204);
  });
  app.delete('/api/organizations/:id',async(req,res)=>{
    const group=await organizationFor(req.params.id,req.user._id);
    if(group.ownerId!==req.user._id)throw bad('Only the organization owner can delete it.',403);
    await books.updateMany({organizationId:group._id},{$set:{organizationName:group.name}});
    await organizations.deleteOne({_id:group._id});
    res.sendStatus(204);
  });
  app.post('/api/organizations/:id/members',async(req,res)=>{
    const group=await organizationFor(req.params.id,req.user._id);
    if(group.ownerId!==req.user._id)throw bad('Only the organization owner can add members.',403);
    const [memberId]=await safeAccountIds([req.body?.memberId]);
    await organizations.updateOne({_id:group._id},{$addToSet:{members:memberId}});
    res.sendStatus(204);
  });
  app.delete('/api/organizations/:id/members/me',async(req,res)=>{
    const group=await organizations.findOne({_id:req.params.id,members:req.user._id});
    if(!group)throw bad('Organization not found.',404);
    if(group.ownerId===req.user._id)throw bad('The organization owner cannot leave it.',403);
    await organizations.updateOne({_id:group._id},{$pull:{members:req.user._id}});
    res.sendStatus(204);
  });
  app.delete('/api/organizations/:id/members/:memberId',async(req,res)=>{
    const group=await organizationFor(req.params.id,req.user._id);
    if(group.ownerId!==req.user._id)throw bad('Only the organization owner can remove members.',403);
    if(req.params.memberId===group.ownerId)throw bad('The organization owner cannot be removed.',400);
    await organizations.updateOne({_id:group._id},{$pull:{members:req.params.memberId}});
    res.sendStatus(204);
  });
  app.post('/api/books',async(req,res)=>{
    const ownerId=req.user._id;
    const organization=await organizationFor(req.body?.organizationId,ownerId);
    const recipientId=req.body?.recipientId;
    if(recipientId===ownerId||!organization.members.includes(recipientId))throw bad('Choose another member as recipient.');
    const contributors=ids(req.body?.contributors);
    if(contributors.some(id=>id===ownerId||id===recipientId||!organization.members.includes(id)))throw bad('Choose contributors from this organization.');
    const item={_id:randomUUID(),organizationId:organization._id,organizationName:organization.name,title:string(req.body?.title,'a book title',72),
      ownerId,recipientId,contributors,editedBy:[ownerId],shared:false,envelopes:[]};
    await books.insertOne(item);
    res.status(201).json({id:item._id});
  });
  app.get('/api/books/:id',async(req,res)=>{
    const item=await bookFor(req.params.id,req.user._id);
    const preview=req.query.preview==='1';
    if(preview&&!canOrganize(item,req.user._id))throw bad('Only the organizer can preview this book.',403);
    const org=await organizations.findOne({_id:item.organizationId},{projection:{name:1}});
    res.json({...bookDetails(item,req.user._id,preview),organizationName:org?.name||item.organizationName||''});
  });
  app.patch('/api/books/:id',async(req,res)=>{
    const item=await bookFor(req.params.id,req.user._id);
    if(!canOrganize(item,req.user._id))throw bad('Only the organizer can edit this book.',403);
    const title=string(req.body?.title,'a book title',72);
    const update={$set:{title},$addToSet:{editedBy:req.user._id}};
    if(req.body?.recipientId!==undefined&&req.body.recipientId!==item.recipientId){
      if(item.shared)throw bad('Unshare this book before changing its recipient.',409);
      const org=await organizationFor(item.organizationId,req.user._id);
      const recipientId=req.body.recipientId;
      if(recipientId===item.ownerId||!org.members.includes(recipientId))throw bad('Choose another member as recipient.');
      update.$set.recipientId=recipientId;
      update.$pull={contributors:recipientId};
    }
    const updated=await books.updateOne({_id:item._id,ownerId:req.user._id,deletedAt:{$exists:false},
      ...(update.$set.recipientId?{shared:false}:{})},update);
    if(!updated.matchedCount)throw bad('This book can no longer be changed.',409);
    res.sendStatus(204);
  });
  app.delete('/api/books/:id',async(req,res)=>{
    const item=await bookFor(req.params.id,req.user._id);
    if(!canOrganize(item,req.user._id))throw bad('Only the organizer can delete this book.',403);
    const updated=await books.updateOne({_id:item._id,ownerId:req.user._id,deletedAt:{$exists:false}},
      {$set:{deletedAt:new Date(),deletedBy:req.user._id}});
    if(!updated.matchedCount)throw bad('This book can no longer be deleted.',409);
    res.sendStatus(204);
  });
  app.post('/api/books/:id/contributors',async(req,res)=>{
    const item=await bookFor(req.params.id,req.user._id);
    if(!canOrganize(item,req.user._id))throw bad('This book cannot be changed.',403);
    const org=await organizationFor(item.organizationId,req.user._id);
    const id=req.body?.memberId;
    if(!org.members.includes(id)||id===item.ownerId||id===item.recipientId)throw bad('Choose another organization member.');
    const updated=await books.updateOne({_id:item._id,deletedAt:{$exists:false}},{$addToSet:{contributors:id}});
    if(!updated.matchedCount)throw bad('Book not found.',404);
    res.sendStatus(204);
  });
  app.delete('/api/books/:id/contributors/:memberId',async(req,res)=>{
    const item=await bookFor(req.params.id,req.user._id);
    if(!canOrganize(item,req.user._id))throw bad('Only the organizer can remove contributors.',403);
    await books.updateOne({_id:item._id,deletedAt:{$exists:false}},{$pull:{contributors:req.params.memberId}});
    res.sendStatus(204);
  });
  app.post('/api/books/:id/envelopes',async(req,_res,next)=>{
    req.book=await bookFor(req.params.id,req.user._id);
    requireEdit(req.book,req.user._id);
    next();
  },maybeUpload,async(req,res)=>{
    const title=string(req.body?.title,'an envelope title',80);
    const date=string(req.body?.date,'an opening date',10,false);
    if(!validDate(date))throw bad('Pick a valid opening date today or later.');
    const envelopeId=randomUUID();
    const firstMessage=prepareMessage(req,{bookId:req.book._id,envelopeId,optional:true});
    const media=firstMessage?.media||[];
    try {
      if(media.length)await attachments.insertMany(media);
      const entry={id:envelopeId,authorId:req.user._id,title,date,messages:firstMessage?[firstMessage.note]:[]};
      const updated=await books.updateOne({_id:req.book._id,deletedAt:{$exists:false},
        ...(req.book.ownerId===req.user._id?{}:{shared:false})},
      {$push:{envelopes:entry},$addToSet:{editedBy:req.user._id}});
      if(!updated.matchedCount)throw bad('This book has already been shared.',409);
    } catch(error) {
      if(media.length)await attachments.deleteMany({_id:{$in:media.map(asset=>asset._id)}});
      throw error;
    }
    res.status(201).json({id:envelopeId});
  });
  app.patch('/api/books/:id/envelopes/:envelopeId',async(req,res)=>{
    const item=await bookFor(req.params.id,req.user._id);
    const entry=item.envelopes.find(e=>e.id===req.params.envelopeId&&!e.deletedAt);
    if(!entry)throw bad('Envelope not found.',404);
    if(!canEditEnvelope(item,entry,req.user._id))throw bad('You do not have permission to edit this envelope.',403);
    const date=string(req.body?.date,'an opening date',10,false);
    if(date!==entry.date&&!validDate(date))throw bad('Pick a valid opening date today or later.');
    const updated=await books.updateOne({_id:item._id,deletedAt:{$exists:false},
      ...(item.ownerId===req.user._id?{}:{shared:false}),
      envelopes:{$elemMatch:{id:req.params.envelopeId,deletedAt:{$exists:false}}}},
    {$set:{'envelopes.$.title':string(req.body?.title,'an envelope title',80),'envelopes.$.date':date},
      $addToSet:{editedBy:req.user._id}});
    if(!updated.matchedCount)throw bad('Envelope not found.',404);
    res.sendStatus(204);
  });
  app.delete('/api/books/:id/envelopes/:envelopeId',async(req,res)=>{
    const item=await bookFor(req.params.id,req.user._id);
    const entry=item.envelopes.find(e=>e.id===req.params.envelopeId&&!e.deletedAt);
    if(!entry)throw bad('Envelope not found.',404);
    if(!canEditEnvelope(item,entry,req.user._id))throw bad('You do not have permission to delete this envelope.',403);
    const updated=await books.updateOne({_id:item._id,deletedAt:{$exists:false},
      ...(item.ownerId===req.user._id?{}:{shared:false}),
      envelopes:{$elemMatch:{id:req.params.envelopeId,deletedAt:{$exists:false}}}},
    {$set:{'envelopes.$.deletedAt':new Date(),'envelopes.$.deletedBy':req.user._id},
      $addToSet:{editedBy:req.user._id}});
    if(!updated.matchedCount)throw bad('Envelope not found.',404);
    if(item.shared){
      const refreshed=await books.findOne({_id:item._id,deletedAt:{$exists:false}},{projection:{envelopes:1}});
      if(!refreshed?.envelopes.some(e=>!e.deletedAt&&e.messages.length)){
        await books.updateOne({_id:item._id,shared:true},{$set:{shared:false},$unset:{sharedAt:''}});
      }
    }
    res.sendStatus(204);
  });
  app.post('/api/books/:id/envelopes/:envelopeId/messages',async(req,_res,next)=>{
    req.book=await bookFor(req.params.id,req.user._id);
    if(!canContribute(req.book,req.user._id))throw bad('You cannot contribute to this book.',403);
    if(!req.book.envelopes.some(entry=>entry.id===req.params.envelopeId&&!entry.deletedAt))throw bad('Envelope not found.',404);
    next();
  },upload,async(req,res)=>{
    const {note,media}=prepareMessage(req,{bookId:req.book._id,envelopeId:req.params.envelopeId,optional:false});
    try {
      if(media.length)await attachments.insertMany(media);
      const updated=await books.updateOne({_id:req.book._id,deletedAt:{$exists:false},
        ...(req.book.ownerId===req.user._id?{}:{shared:false}),
        envelopes:{$elemMatch:{id:req.params.envelopeId,deletedAt:{$exists:false}}}},
      {$push:{'envelopes.$.messages':note},$addToSet:{editedBy:req.user._id}});
      if(!updated.matchedCount)throw bad('This book was shared before the message could be saved.',409);
    } catch(error) {
      if(media.length)await attachments.deleteMany({_id:{$in:media.map(asset=>asset._id)}});
      throw error;
    }
    res.status(201).json({id:note.id});
  });
  app.patch('/api/books/:id/envelopes/:envelopeId/messages/:messageId',async(req,_res,next)=>{
    req.book=await bookFor(req.params.id,req.user._id);
    const entry=req.book.envelopes.find(e=>e.id===req.params.envelopeId&&!e.deletedAt);
    if(!entry)throw bad('Envelope not found.',404);
    const existing=entry.messages.find(m=>m.id===req.params.messageId);
    if(!existing)throw bad('Message not found.',404);
    if(!canEditMessage(req.book,existing,req.user._id))throw bad('Only the author can edit this message.',403);
    req.existingMessage=existing;
    next();
  },maybeUpload,async(req,res)=>{
    const body=string(req.body?.body,'a message',1000,false);
    const audience=req.body?.audience??req.existingMessage.audience;
    if(!['group','private'].includes(audience))throw bad('Choose who can read the message.');
    const removePhoto=req.body?.removePhoto==='1'||req.body?.removePhoto===true;
    const removeVoice=req.body?.removeVoice==='1'||req.body?.removeVoice===true;
    const uploaded=[['photo',req.files?.photo?.[0]],['voice',req.files?.voice?.[0]]].filter(([,file])=>file);
    if(hosted&&uploaded.reduce((bytes,[,file])=>bytes+file.size,0)>hostedUploadLimit){
      throw bad('Keep the photo and voice note under 4 MB combined.',413);
    }
    for(const [kind,file] of uploaded){
      const types=kind==='photo'?photoTypes:audioTypes;
      if(!types.has(file.mimetype)||!file.size||(kind==='photo'&&file.size>10*1024*1024)){
        throw bad('Choose a supported image or audio file within the size limit.');
      }
    }
    const nextMedia=[];
    const newAttachments=[];
    const removedIds=[];
    for(const kind of ['photo','voice']){
      const oldAsset=(req.existingMessage.media||[]).find(a=>a.kind===kind);
      const file=req.files?.[kind]?.[0];
      if(file){
        const doc={_id:randomUUID(),bookId:req.book._id,envelopeId:req.params.envelopeId,
          messageId:req.existingMessage.id,kind,type:file.mimetype,bytes:file.buffer,
          caption:kind==='photo'?string(req.body?.caption,'a photo description',180,false):''};
        newAttachments.push(doc);
        nextMedia.push({id:doc._id,kind,caption:doc.caption});
        if(oldAsset)removedIds.push(oldAsset.id);
      } else if(kind==='photo'?removePhoto:removeVoice){
        if(oldAsset)removedIds.push(oldAsset.id);
      } else if(oldAsset){
        const caption=kind==='photo'&&req.body?.caption!==undefined
          ?string(req.body.caption,'a photo description',180,false)
          :(oldAsset.caption||'');
        nextMedia.push({...oldAsset,caption});
      }
    }
    if(!body&&!nextMedia.length)throw bad('Write a message or keep an attachment.');
    try {
      if(newAttachments.length)await attachments.insertMany(newAttachments);
      const updated=await books.updateOne(
        {
          _id:req.book._id,
          deletedAt:{$exists:false},
          ...(req.book.ownerId===req.user._id?{}:{shared:false}),
          envelopes:{$elemMatch:{
            id:req.params.envelopeId,
            deletedAt:{$exists:false},
            messages:{$elemMatch:{id:req.params.messageId,authorId:req.user._id}},
          }},
        },
        {$set:{
          'envelopes.$[entry].messages.$[note].body':body,
          'envelopes.$[entry].messages.$[note].audience':audience,
          'envelopes.$[entry].messages.$[note].media':nextMedia,
        },$addToSet:{editedBy:req.user._id}},
        {arrayFilters:[
          {'entry.id':req.params.envelopeId,'entry.deletedAt':{$exists:false}},
          {'note.id':req.params.messageId,'note.authorId':req.user._id},
        ]},
      );
      if(!updated.matchedCount)throw bad('This message can no longer be edited.',409);
      if(removedIds.length)await attachments.deleteMany({_id:{$in:removedIds}});
    } catch(error) {
      if(newAttachments.length)await attachments.deleteMany({_id:{$in:newAttachments.map(a=>a._id)}});
      throw error;
    }
    res.sendStatus(204);
  });
  app.delete('/api/books/:id/envelopes/:envelopeId/messages/:messageId',async(req,res)=>{
    const item=await bookFor(req.params.id,req.user._id);
    const entry=item.envelopes.find(e=>e.id===req.params.envelopeId&&!e.deletedAt);
    if(!entry)throw bad('Envelope not found.',404);
    const existing=entry.messages.find(m=>m.id===req.params.messageId);
    if(!existing)throw bad('Message not found.',404);
    if(!canDeleteMessage(item,existing,req.user._id))throw bad('You cannot delete this message.',403);
    const updated=await books.updateOne({_id:item._id,deletedAt:{$exists:false},
      ...(item.ownerId===req.user._id?{}:{shared:false}),
      envelopes:{$elemMatch:{id:req.params.envelopeId,deletedAt:{$exists:false}}}},
    {$pull:{'envelopes.$.messages':{id:req.params.messageId}},$addToSet:{editedBy:req.user._id}});
    if(!updated.matchedCount)throw bad('Envelope not found.',404);
    await attachments.deleteMany({bookId:item._id,envelopeId:req.params.envelopeId,messageId:req.params.messageId});
    if(item.shared){
      const refreshed=await books.findOne({_id:item._id,deletedAt:{$exists:false}},{projection:{envelopes:1}});
      if(!refreshed?.envelopes.some(e=>!e.deletedAt&&e.messages.length)){
        await books.updateOne({_id:item._id,shared:true},{$set:{shared:false},$unset:{sharedAt:''}});
      }
    }
    res.sendStatus(204);
  });
  app.post('/api/books/:id/share',async(req,res)=>{
    const item=await bookFor(req.params.id,req.user._id);
    if(item.ownerId!==req.user._id)throw bad('Only the organizer can share this book.',403);
    if(item.shared)return res.sendStatus(204);
    if(!item.envelopes.some(envelope=>!envelope.deletedAt&&envelope.messages.length))throw bad('Add at least one message before sharing.');
    const updated=await books.updateOne({_id:item._id,shared:false,deletedAt:{$exists:false}},{$set:{shared:true,sharedAt:new Date()}});
    if(!updated.matchedCount&&!(await books.findOne({_id:item._id,shared:true})))throw bad('Add at least one message before sharing.');
    res.sendStatus(204);
  });
  app.delete('/api/books/:id/share',async(req,res)=>{
    const item=await bookFor(req.params.id,req.user._id);
    if(item.ownerId!==req.user._id)throw bad('Only the organizer can unshare this book.',403);
    await books.updateOne({_id:item._id,deletedAt:{$exists:false}},{$set:{shared:false},$unset:{sharedAt:''}});
    res.sendStatus(204);
  });
  app.get('/api/media/:id',async(req,res)=>{
    const id=req.params.id;
    const asset=isValidId(id)&&await attachments.findOne({_id:id},{projection:{bookId:1,envelopeId:1,messageId:1}});
    if(!asset)throw bad('Attachment not found.',404);
    const item=await bookFor(asset.bookId,req.user._id);
    const entry=item.envelopes.find(e=>e.id===asset.envelopeId);
    const note=entry?.messages.find(m=>m.id===asset.messageId&&m.media.some(a=>a.id===id));
    if(!entry||entry.deletedAt||!note||!canRead(item,entry,note,req.user._id))throw bad('Attachment not found.',404);
    const stored=await attachments.findOne({_id:id},{projection:{bytes:1,type:1}});
    if(!stored)throw bad('Attachment not found.',404);
    res.type(stored.type).send(Buffer.from(stored.bytes.buffer));
  });

  app.use('/api',(_req,_res,next)=>next(bad('This endpoint does not exist.',404)));
  const dist=fileURLToPath(new URL('../../frontend/dist/',import.meta.url));
  if(!hosted&&existsSync(dist)) {
    app.use(express.static(dist));
    app.get('/{*route}',(_req,res)=>res.sendFile('index.html',{root:dist}));
  }
  app.use((error,_req,res,_next)=>{
    const status=error instanceof multer.MulterError?(error.code==='LIMIT_FILE_SIZE'?413:400):error.status||500;
    if(status>=500)console.error(hosted?error.name:error);
    res.status(status).json({error:status>=500?'TimeCapsules could not complete the request.':error.message});
  });
  return app;
}
