import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { AgentTools } from './tools';

// Explicit extension only. Do not load project extensions or user-configured
// MCP servers. Credentials stay out of the project, model input and argv.
const extension = `
export default async function(pi) {
  const url=process.env.LOOM_PAPER_URL, token=process.env.LOOM_PAPER_TOKEN;
  delete process.env.LOOM_PAPER_URL;
  delete process.env.LOOM_PAPER_TOKEN;
  async function invoke(method, params, signal) {
    const response=await fetch(url,{method:'POST',signal,redirect:'error',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
    if(!response.ok) throw new Error('Loom paper tools are unavailable.');
    const data=await response.json();
    if(data.error) throw new Error(data.error.message);
    return data.result;
  }
  const list=await invoke('tools/list',{},AbortSignal.timeout(5000));
  for(const tool of list.tools) {
    pi.registerTool({name:tool.name,label:tool.name,description:tool.description,parameters:tool.inputSchema,
      async execute(id,args,signal) {
        const result=await invoke('tools/call',{name:tool.name,arguments:args},signal);
        if(result.isError) throw new Error(result.content[0].text);
        return {content:result.content,details:{}};
      }
    });
  }
}`;
export async function createCliTools(kind: 'pi' | 'claude', tools: AgentTools) {
  const folder = await mkdtemp(join(tmpdir(), 'loom-paper-tools-'));
  const path = join(folder, kind === 'pi' ? 'paper.mjs' : 'mcp.json');
  const close = () => rm(folder, { recursive: true, force: true });
  try {
    await writeFile(
      path,
      kind === 'pi'
        ? extension
        : JSON.stringify({
            mcpServers: {
              loom: {
                type: 'http',
                url: tools.url,
                headers: { Authorization: 'Bearer ' + tools.token },
              },
            },
          }),
      { mode: 0o600 },
    );
    const env: NodeJS.ProcessEnv =
      kind === 'pi' ? { LOOM_PAPER_URL: tools.url, LOOM_PAPER_TOKEN: tools.token } : {};
    return { path, env, close };
  } catch (error) {
    await close();
    throw error;
  }
}
