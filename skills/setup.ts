export const marketplace = "https://github.com/unownone/skills";
export const setupPrompt = `Set up Resume AI for me in this client. Check what’s already installed. Add the marketplace ${marketplace} and install only the Resume AI plugin (resume-ai@unownone-skills). Verify that both skills, resume-ai and resume-ai-import, and the MCP connection to https://resumes.ikr.one/mcp are available.

Handle the setup steps you can. If I need to sign in or approve access, open the official flow and wait for me. Never ask for credentials in chat. If this client needs manual setup, use https://ikr.one/skills/resume-ai/ and give me the next step.

Once connected, ask whether I want to import a file, start fresh or tailor a saved resume. Keep my work private and ask before changing a saved draft or publishing anything.`;
