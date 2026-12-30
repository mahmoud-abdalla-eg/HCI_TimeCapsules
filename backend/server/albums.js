import {randomBytes, randomUUID} from 'node:crypto';
import multer from 'multer';

const moments = [
  [8777857, 'On the pier', 'Friends laughing on a Lisbon waterfront pier', 'Kampus Production', 'happy-friends-on-pier'],
  [1187520, 'The long way through town', 'Two friends walking down a cobblestone street', 'Bas Masseus', 'two-man-walking-in-between-of-buildings-toward-with-concrete-building'],
  [8380020, 'A picnic by the water', 'Friends taking a selfie on a picnic blanket near the Vasco da Gama Bridge', 'Kampus Production', 'a-woman-taking-a-selfie-with-her-friends'],
  [8720179, 'Dancing under the bridge', 'Three friends dancing with the 25 de Abril Bridge in the background', 'Kampus Production', 'group-of-friends-dancing-under-the-sun'],
  [5152482, 'Time on the balcony', 'Friends spending time together on a Lisbon balcony', 'Maor Attias', 'men-having-fun-on-a-balcony'],
  [20157737, 'Back by the river', 'Friends sitting at the Lisbon waterfront on a cloudy day', 'Efe Ersoy', 'back-view-of-a-group-of-friends-sitting-on-a-shore-in-city-an-drinking-beer'],
];
const example = {
  _id: 'lisbon-weekend', ownerId: 'sara', title: 'A weekend in Lisbon',
  description: 'A sample travel album with street walks, a picnic, and afternoons by the Lisbon waterfront.',
  photos: moments.map(([sourceId, caption, alt, photographer, slug], index) => ({
    id: 'lisbon-' + (index + 1), src: '/assets/album/pexels-' + sourceId + '.jpg', caption, alt,
    credit: {photographer, url: 'https://www.pexels.com/photo/' + slug + '-' + sourceId + '/'},
  })),
};

function publicAlbum(album, root) {
  return {
    id: album._id, title: album.title, description: album.description, sample: album._id === example._id,
    photos: album.photos.map(photo => ({
      id: photo.id, caption: photo.caption, alt: photo.alt, credit: photo.credit, src: photo.src || root + '/' + photo.id,
    })),
  };
}

export async function albumRoutes(app, db, bad, readText, photoSizeLimit = 8 * 1024 * 1024) {
  const albums = db.collection('albums');
  const files = db.collection('albumPhotos');
  await albums.createIndex({shareCode: 1}, {unique: true, sparse: true});
  await albums.createIndex({ownerId: 1});
  await albums.updateOne({_id: example._id}, {$setOnInsert: example}, {upsert: true});
  // Refresh built-in photo paths without changing user uploads or share settings.
  await albums.bulkWrite(example.photos.flatMap(photo => [
    {
      updateOne: {
        filter: {_id: example._id, photos: {$elemMatch: {id: photo.id, src: '/album/lisbon.png'}}},
        update: {$set: {'photos.$': photo}},
      },
    },
    {
      updateOne: {
        filter: {_id: example._id, photos: {$elemMatch: {id: photo.id, src: photo.src.replace('/assets', '')}}},
        update: {$set: {'photos.$.src': photo.src}},
      },
    },
  ]));
  await albums.updateOne(
    {_id: example._id, description: 'We spent two days walking uphill, stopping for coffee, and taking the long way back.'},
    {$set: {description: example.description}},
  );
  const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const upload = multer({
    storage: multer.memoryStorage(), limits: {fileSize: photoSizeLimit, files: 1, fields: 1, fieldSize: 1000},
  }).single('photo');

  function missing() {return bad('This photo book is unavailable.', 404);}
  async function findOwnerAlbum(req) {
    const album = await albums.findOne({_id: req.params.id, ownerId: req.user._id, deletedAt: {$exists: false}});
    if (!album) throw missing();
    return album;
  }
  async function findSharedAlbum(req) {
    if (!/^[A-Za-z0-9_-]{24}$/.test(req.params.code)) throw missing();
    const album = await albums.findOne({shareCode: req.params.code, deletedAt: {$exists: false}});
    if (!album) throw missing();
    return album;
  }
  async function sendPhoto(album, req, res) {
    if (!album.photos.some(photo => photo.id === req.params.photoId && !photo.src)) throw missing();
    const photo = await files.findOne({_id: req.params.photoId, albumId: album._id});
    if (!photo) throw missing();
    res.set('Cross-Origin-Resource-Policy', 'same-origin').type(photo.type).send(Buffer.from(photo.bytes.buffer));
  }

  app.get('/api/album-example', (_req, res) => res.json(publicAlbum(example)));
  app.get('/api/shared-albums/:code', async (req, res) => {
    const album = await findSharedAlbum(req);
    res.json(publicAlbum(album, '/api/shared-albums/' + req.params.code + '/photos'));
  });
  app.get('/api/shared-albums/:code/photos/:photoId', async (req, res) => {
    await sendPhoto(await findSharedAlbum(req), req, res);
  });

  return function registerOwnerRoutes() {
    app.get('/api/albums', async (req, res) => {
      const owned = await albums.find({ownerId: req.user._id, deletedAt: {$exists: false}}).sort({createdAt: -1}).toArray();
      res.json(owned.map(album => ({
        id: album._id, title: album.title, count: album.photos.length,
        cover: album.photos[0] && (album.photos[0].src || '/api/albums/' + album._id + '/photos/' + album.photos[0].id),
      })));
    });
    app.post('/api/albums', async (req, res) => {
      const id = randomUUID();
      await albums.insertOne({
        _id: id, ownerId: req.user._id, title: readText(req.body?.title, 'a book title', 72),
        description: readText(req.body?.description, 'a book description', 240, false),
        photos: [], createdAt: new Date(),
      });
      res.status(201).json({id});
    });
    app.get('/api/albums/:id', async (req, res) => {
      const album = await findOwnerAlbum(req);
      res.json({...publicAlbum(album, '/api/albums/' + album._id + '/photos'), shareCode: album.shareCode});
    });
    app.patch('/api/albums/:id', async (req, res) => {
      const album = await findOwnerAlbum(req);
      const title = readText(req.body?.title, 'a photo book title', 72);
      const description = readText(req.body?.description, 'a description', 240, false);
      const updated = await albums.updateOne({_id: album._id, ownerId: req.user._id, deletedAt: {$exists: false}},
        {$set: {title, description}});
      if (!updated.matchedCount) throw bad('This photo book can no longer be changed.', 409);
      res.sendStatus(204);
    });
    app.delete('/api/albums/:id', async (req, res) => {
      const album = await findOwnerAlbum(req);
      const updated = await albums.updateOne({_id: album._id, ownerId: req.user._id, deletedAt: {$exists: false}},
        {$set: {deletedAt: new Date(), deletedBy: req.user._id}});
      if (!updated.matchedCount) throw bad('This photo book can no longer be deleted.', 409);
      res.sendStatus(204);
    });
    app.get('/api/albums/:id/photos/:photoId', async (req, res) => {
      await sendPhoto(await findOwnerAlbum(req), req, res);
    });
    app.patch('/api/albums/:id/photos/:photoId', async (req, res) => {
      const album = await findOwnerAlbum(req);
      const caption = readText(req.body?.caption, 'a caption', 160, false);
      const alt = caption || 'Photo from ' + album.title;
      const updated = await albums.updateOne(
        {_id: album._id, ownerId: req.user._id, deletedAt: {$exists: false}, 'photos.id': req.params.photoId},
        {$set: {'photos.$.caption': caption, 'photos.$.alt': alt}},
      );
      if (!updated.matchedCount) throw missing();
      res.sendStatus(204);
    });
    app.delete('/api/albums/:id/photos/:photoId', async (req, res) => {
      const album = await findOwnerAlbum(req);
      const updated = await albums.updateOne(
        {_id: album._id, ownerId: req.user._id, deletedAt: {$exists: false}},
        {$pull: {photos: {id: req.params.photoId}}},
      );
      if (!updated.modifiedCount) throw missing();
      await files.deleteOne({_id: req.params.photoId, albumId: album._id});
      await albums.updateOne({_id: album._id, photos: {$size: 0}}, {$unset: {shareCode: ''}});
      res.sendStatus(204);
    });
    app.post('/api/albums/:id/photos', async (req, _res, next) => {
      req.album = await findOwnerAlbum(req);
      next();
    }, upload, async (req, res) => {
      const file = req.file;
      if (!file?.size || !imageTypes.has(file.mimetype)) throw bad('Choose a JPG, PNG, or WebP photo.');
      const caption = readText(req.body?.caption, 'a caption', 160, false);
      const id = randomUUID();
      const albumId = req.album._id;
      await files.insertOne({_id: id, albumId, type: file.mimetype, bytes: file.buffer});
      try {
        const result = await albums.updateOne({_id: albumId, 'photos.35': {$exists: false}}, {
          $push: {photos: {id, caption, alt: caption || 'Photo from ' + req.album.title}},
        });
        if (!result.matchedCount) throw bad('This photo book is full. It can hold up to 36 photos.');
      } catch (error) {
        await files.deleteOne({_id: id});
        throw error;
      }
      res.status(201).json({id});
    });
    app.post('/api/albums/:id/share', async (req, res) => {
      const album = await findOwnerAlbum(req);
      if (!album.photos.length) throw bad('Add a photo before sharing.');
      const shared = await albums.findOneAndUpdate({_id: album._id}, [
        {$set: {shareCode: {$ifNull: ['$shareCode', randomBytes(18).toString('base64url')]}}},
      ], {returnDocument: 'after'});
      res.json({shareCode: shared.shareCode});
    });
    app.delete('/api/albums/:id/share', async (req, res) => {
      const album = await findOwnerAlbum(req);
      await albums.updateOne({_id: album._id}, {$unset: {shareCode: ''}});
      res.sendStatus(204);
    });
  };
}
