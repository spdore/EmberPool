import { surfaceShader,solidVertex,bottleVertex,posterShader,shaftShade } from './material.mjs'
import { bottleShader } from '../cellar.mjs'
import { ballShader,ballVertex,contactShader,contactVertex } from './balls.mjs'
import { spriteVertex,haloShader,shadowShader } from './sprites.mjs'
import { pathVertex,pathShader } from './paths.mjs'
import {bloomVertex,bloomShader} from './effects.mjs'

export function shaderPairs(){
  const inst=solidVertex(true), quarter=solidVertex(false,true)
  return [
    ['skill',bloomVertex,bloomShader],
    ['depth',inst,'void main(){}'],['lounge',inst,surfaceShader('lounge')],['floor',inst,surfaceShader('floor')],
    ['glass',inst,surfaceShader('glass')],['cellar',bottleVertex,bottleShader],
    ['art',solidVertex(),posterShader],['rails',quarter,surfaceShader('rails')],
    ['bed',quarter,surfaceShader('bed')],['frame',quarter,surfaceShader('frame')],
    ['shaftShade',quarter,shaftShade],
    ['cue',solidVertex(false,false,true),surfaceShader('cue')],
    ['shade',spriteVertex(false),shadowShader],['halo',spriteVertex(true),haloShader],
    ['balls',ballVertex,ballShader],['contact',contactVertex,contactShader],
    ['paths',pathVertex,pathShader],['fixture',solidVertex(),surfaceShader('fixture')]
  ]
}
