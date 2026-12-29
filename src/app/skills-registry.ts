export interface SkillEntry {
  slug: string;
  role: string;
  summary: string;
  githubUrl: string;
}

export const SKILLS_INSTALL_COMMAND = 'npx skills add felixpy/vitrine';
export const SKILLS_INSTALL_PROMPT =
  'Install the 3D agent skills from https://github.com/felixpy/vitrine';
export const SKILLS_GITHUB_ROOT_URL = 'https://github.com/felixpy/vitrine/tree/main/skills';

const RAW_SKILLS: ReadonlyArray<Omit<SkillEntry, 'githubUrl'>> = [
  {
    slug: 'vitrine-director',
    role: 'Direction',
    summary: 'Develop an idea, stage it across views and refine the experience through critique.',
  },
  {
    slug: 'vitrine-blender',
    role: 'Blender',
    summary: 'Build and bake assets, then check scale, surfaces and motion after export.',
  },
  {
    slug: 'vitrine-threejs-webgpu',
    role: 'WebGPU + TSL',
    summary: 'Choose how to render light, materials and motion within the available GPU budget.',
  },
  {
    slug: 'vitrine-soundscape',
    role: 'Web Audio',
    summary: 'Design sounds that respond to motion, space and the listener’s point of view.',
  },
  {
    slug: 'vitrine-visual-qa',
    role: 'QA & Capture',
    summary: 'Compare live views, diagnose visual defects and verify the final recording.',
  },
];

export const SKILLS: readonly SkillEntry[] = RAW_SKILLS.map((skill) => ({
  ...skill,
  githubUrl: `${SKILLS_GITHUB_ROOT_URL}/${skill.slug}`,
}));
