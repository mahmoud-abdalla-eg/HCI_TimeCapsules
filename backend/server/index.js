import {connectTimeCapsules} from './app.js';

const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/timecapsules';
const port = Number(process.env.PORT || 4000);
let connection;
try {
  connection = await connectTimeCapsules(uri);
} catch (error) {
  console.error('Cannot start TimeCapsules. Start local MongoDB and check MONGODB_URI.',error.message);
  process.exit(1);
}
const {app,client} = connection;
const server=app.listen(port,'127.0.0.1',()=>console.log('TimeCapsules API: http://127.0.0.1:'+port));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(async()=>{await client.close();process.exit(0);}));
