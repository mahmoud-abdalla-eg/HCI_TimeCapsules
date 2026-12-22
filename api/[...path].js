import {connectTimeCapsules} from '../backend/server/app.js';

export const config = {api:{bodyParser:false}};
let connection;

export default async function handler(req, res) {
  if (!process.env.MONGODB_URI) {
    return res.status(503).json({error:'TimeCapsules is waiting for its database connection.'});
  }
  connection ??= connectTimeCapsules(process.env.MONGODB_URI, {
    hosted:true,
    database:process.env.MONGODB_DB || 'timecapsules',
  }).catch(error => {
    connection = undefined;
    throw error;
  });
  let app;
  try {
    ({app} = await connection);
  } catch (error) {
    console.error('TimeCapsules database initialization failed:',error.name);
    return res.status(503).json({error:'TimeCapsules could not connect to its database.'});
  }
  return app(req,res);
}
