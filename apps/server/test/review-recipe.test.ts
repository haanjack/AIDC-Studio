import { expect, it } from 'vitest';
import { reviewRecipe, REVIEW_VIEWS } from '../../web/src/viewer/assets/reviewRecipe.ts';
import { GRAPHICS_PRESETS } from '../../web/src/app/graphics.ts';

it('records the actual orbit pose and output pixels without retaining mutable references', () => {
  const position = [1, 2, 3], target = [0, 1, 0];
  const recipe = reviewRecipe('aisle', { position, target, verticalFovDeg: 46 }, 1785, 1500, GRAPHICS_PRESETS.presentation, 1.5);
  position[0] = 99; target[0] = 99;
  expect(recipe.camera.position).toEqual([1, 2, 3]); expect(recipe.camera.target).toEqual([0, 1, 0]);
  expect(recipe.output).toEqual({ width: 1785, height: 1500 });
  expect(recipe.views).toEqual(REVIEW_VIEWS); expect(recipe.views).not.toBe(REVIEW_VIEWS);
  expect(recipe.quality.adaptive).toBe(false);
  expect(() => reviewRecipe('aisle', { position: [NaN, 0, 0], target: [0, 0, 0], verticalFovDeg: 46 }, 100, 100, GRAPHICS_PRESETS.presentation, 1.5)).toThrow();
});

it('inspects the upper GPU and lower NIC tiers on the same assembled exterior scene',()=>{
 const recipe=reviewRecipe('gpu',{...REVIEW_VIEWS.gpu,verticalFovDeg:46},1042,586,GRAPHICS_PRESETS.presentation,1.5);
 expect(recipe.representation).toBe('generic-visual-reference');expect(recipe.views).toEqual(REVIEW_VIEWS);
});
