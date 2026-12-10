import { Bone, ListSkeleton, SkeletonScreen } from '../Skeleton.tsx';

export default function Loading() {
  return (
    <SkeletonScreen label="club">
      <div className="topbar">
        <Bone w="55%" h={28} />
        <Bone w={130} h={44} style={{ borderRadius: 12 }} />
      </div>
      <section className="card-dark">
        <Bone w={100} h={13} />
        <Bone w="65%" h={36} />
        <Bone w="45%" h={13} />
      </section>
      <Bone w={150} h={18} />
      <ListSkeleton rows={5} />
    </SkeletonScreen>
  );
}
