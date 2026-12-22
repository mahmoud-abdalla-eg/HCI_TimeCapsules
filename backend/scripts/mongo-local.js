import { readdir, mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const storage=fileURLToPath(new URL('../.local/',import.meta.url));
const base=join(storage,'mongodb');
let executable=process.env.MONGOD_PATH;
if (!executable) {
  const packages=await readdir(base,{withFileTypes:true}).catch(()=>[]);
  const extracted=packages.find(item=>item.isDirectory()&&item.name.startsWith('mongodb-'));
  executable=extracted?join(base,extracted.name,'bin','mongod.exe'):'mongod';
}
const dbPath=join(storage,'data');
await mkdir(dbPath,{recursive:true});
const server=spawn(executable,['--dbpath',dbPath,'--bind_ip','127.0.0.1','--port','27017'],{stdio:'inherit',windowsHide:true});
server.on('error',error=>{
  console.error('MongoDB could not start. Set MONGOD_PATH or install the MongoDB Community Server.',error.message);
  process.exitCode=1;
});
server.on('exit',code=>{process.exitCode=code??0;});
for(const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>server.kill(signal));
