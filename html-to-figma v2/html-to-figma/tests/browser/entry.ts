import { Session } from '../../src/parser/session';
import { analyze, layoutOptions } from '../../src/converter/analyze';
import { pairThemes, resolvePairs } from '../../src/converter/themes';
import { prerender } from '../../src/parser/prerender';
import { loadAssets } from '../../src/parser/assets';
import { walk } from '../../src/utils/ir';
(window as any).h2f = { loadAssets, prerender, Session, analyze, layoutOptions, pairThemes, resolvePairs, walk };
