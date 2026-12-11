import { ListSkeleton, SkeletonScreen } from '../Skeleton.tsx';

export default function Loading() {
  return (
    <SkeletonScreen label="history" back="/">
      <ListSkeleton rows={10} />
    </SkeletonScreen>
  );
}
