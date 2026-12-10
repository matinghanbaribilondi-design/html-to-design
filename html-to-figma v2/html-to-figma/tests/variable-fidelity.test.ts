import { afterEach, expect, it, vi } from 'vitest';
import { prepareVariables } from '../src/main/variables';
afterEach(()=>{vi.unstubAllGlobals();});
it('does not round fractional source geometry to match an existing integer variable',async()=>{
 const variable={id:'v16',resolvedType:'FLOAT',valuesByMode:{default:16}};
 vi.stubGlobal('figma',{currentPage:{explicitVariableModes:{}},variables:{getLocalVariableCollectionsAsync:async()=>[{id:'spacing',name:'Spacing',defaultModeId:'default',modes:[{modeId:'default'}],variableIds:['v16']}],getVariableByIdAsync:async()=>variable}});
 const report={warnings:[],variables:{reused:0}} as any;
 const binding=await prepareVariables({colors:[],floats:[],textStyles:[],effects:[]},{variableMode:'figma',createSpacingVariables:true,createColorVariables:false} as any,null,report);
 expect(binding.floatFor('spacing',16)).toBe(variable);
 expect(binding.floatFor('spacing',15.6)).toBeNull();
});
