import { useMemo, type Dispatch, type SetStateAction } from 'react'
import type { BuilderAction, BuilderState, StatusKind } from './network-builder-page.reducer.ts'

/**
 * Stable setX wrappers backed by the builder reducer (dispatch is stable), so call sites and effect dependency
 * arrays can use them like useState setters.
 */
export function useBuilderActions(dispatch: Dispatch<BuilderAction>) {
  return useMemo(
    () => ({
      setTopology: (v: SetStateAction<BuilderState['topology']>) =>
        dispatch({ type: 'set', key: 'topology', value: v }),
      setSelectedNodeId: (v: SetStateAction<BuilderState['selectedNodeId']>) =>
        dispatch({ type: 'set', key: 'selectedNodeId', value: v }),
      setSelectedEdgeId: (v: SetStateAction<BuilderState['selectedEdgeId']>) =>
        dispatch({ type: 'set', key: 'selectedEdgeId', value: v }),
      setShowValidation: (v: SetStateAction<boolean>) =>
        dispatch({ type: 'set', key: 'showValidation', value: v }),
      setShowState: (v: SetStateAction<boolean>) =>
        dispatch({ type: 'set', key: 'showState', value: v }),
      setShowVersions: (v: SetStateAction<boolean>) =>
        dispatch({ type: 'set', key: 'showVersions', value: v }),
      setShowTutorial: (v: SetStateAction<boolean>) =>
        dispatch({ type: 'set', key: 'showTutorial', value: v }),
      setGuidedActive: (v: SetStateAction<boolean>) =>
        dispatch({ type: 'set', key: 'guidedActive', value: v }),
      setSaving: (v: SetStateAction<boolean>) => dispatch({ type: 'set', key: 'saving', value: v }),
      // Status-bar message. The severity drives the icon and the colour, so a
      // failure can never be reported in success-green.
      notify: (text: string, kind: StatusKind = 'info') =>
        dispatch({ type: 'set', key: 'status', value: { text, kind } }),
      clearStatus: () => dispatch({ type: 'set', key: 'status', value: null }),
      setTraceResult: (v: SetStateAction<BuilderState['traceResult']>) =>
        dispatch({ type: 'set', key: 'traceResult', value: v }),
      setTraceStep: (v: SetStateAction<number>) =>
        dispatch({ type: 'set', key: 'traceStep', value: v }),
      setIsAnimating: (v: SetStateAction<boolean>) =>
        dispatch({ type: 'set', key: 'isAnimating', value: v }),
      setIsPaused: (v: SetStateAction<boolean>) =>
        dispatch({ type: 'set', key: 'isPaused', value: v }),
      setAnimSpeed: (v: SetStateAction<number>) =>
        dispatch({ type: 'set', key: 'animSpeed', value: v }),
      setLiveMode: (v: SetStateAction<boolean>) =>
        dispatch({ type: 'set', key: 'liveMode', value: v }),
      setHistTick: (v: SetStateAction<number>) =>
        dispatch({ type: 'set', key: 'histTick', value: v }),
    }),
    [dispatch],
  )
}
