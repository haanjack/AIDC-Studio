#[compute]
#version 450
layout(local_size_x=64,local_size_y=1,local_size_z=1) in;
layout(set=0,binding=0,std430) readonly restrict buffer Temperatures { float temperature_data[]; };
layout(set=0,binding=1,std430) readonly restrict buffer Velocities { float velocity_data[]; };
layout(set=0,binding=2,std430) readonly restrict buffer Solids { uint solid_data[]; };
layout(set=0,binding=3,std430) readonly restrict buffer FacesX { uint face_x[]; };
layout(set=0,binding=4,std430) readonly restrict buffer FacesY { uint face_y[]; };
layout(set=0,binding=5,std430) readonly restrict buffer FacesZ { uint face_z[]; };
layout(set=0,binding=6,std430) readonly restrict buffer Seeds { uint seed_data[]; };
struct Particle { vec4 current; vec4 previous; uvec4 counters; };
layout(set=0,binding=7,std430) restrict buffer Particles { Particle particles[]; };
layout(rgba32f,set=0,binding=8) uniform writeonly image2D head_image;
layout(rgba32f,set=0,binding=9) uniform writeonly image2D previous_image;
layout(push_constant,std430) uniform Parameters {
    ivec4 dims;
    vec4 origin_cell;
    vec4 time_speed;
    ivec4 rendering;
} params;
#include "fidelity_advection.glslinc"

uint random_uint(inout uint state) { state=state*1664525u+1013904223u; return state; }
float random01(inout uint state) { return float(random_uint(state)>>8u)*(1.0/16777216.0); }
void spawn_particle(inout Particle particle,inout uint random_state,bool spread_age) {
    int seed_count=int(params.time_speed.z);
    int cell=int(seed_data[random_uint(random_state)%uint(seed_count)]);
    ivec3 cell3=ivec3(cell%params.dims.x,(cell/params.dims.x)%params.dims.y,cell/(params.dims.x*params.dims.y));
    vec3 jitter=vec3(random01(random_state),random01(random_state),random01(random_state));
    particle.current.xyz=params.origin_cell.xyz+(vec3(cell3)+vec3(0.05)+jitter*0.9)*params.origin_cell.w;
    particle.previous=vec4(particle.current.xyz,3.0+5.0*random01(random_state));
    particle.current.w=spread_age?random01(random_state)*particle.previous.w*0.8:0.0;
    particle.counters.w=floatBitsToUint(particle.current.w);
    particle.counters.z++;
}
void main() {
    uint index=gl_GlobalInvocationID.x;
    if(index>=uint(params.dims.w)) return;
    Particle particle=particles[index];
    int mode=params.rendering.z;
    if(mode==2) {
        vec3 original=particle.current.xyz;
        vec3 sample_value;
        sample_flow(original,sample_value);
        vec3 point=original;
        int status=advect(point,particle.previous.w);
        particle.current.xyz=point;
        particle.previous.xyz=sample_value;
        particle.counters.x=uint(status);
        particles[index]=particle;
        return;
    }
    uint random_state=particle.counters.x;
    bool safe_tail=false;
    if(mode==1) {
        random_state=index*747796405u+2317u;
        particle.counters=uvec4(0u);
        spawn_particle(particle,random_state,true);
    } else {
        vec3 original=particle.current.xyz;
        particle.current.w+=params.time_speed.x;
        vec3 point=original;
        int status=particle.current.w>particle.previous.w?3:advect(point,params.time_speed.x);
        safe_tail=(status==0||status==1);
        if(status==2) particle.counters.y++;
        if(safe_tail) {
            particle.current.xyz=point;
            // A simulation-time trail stays legible when the render rate increases.
            // Reset the anchor if its chord would cut a solid/corner/thin face.
            if(particle.current.w-uintBitsToFloat(particle.counters.w)>=0.08||!fluid_segment(particle.previous.xyz,point)) {
                particle.previous.xyz=original;
                particle.counters.w=floatBitsToUint(particle.current.w);
            }
            safe_tail=fluid_segment(particle.previous.xyz,point);
        } else spawn_particle(particle,random_state,false);
    }
    particle.counters.x=random_state;
    int cell=fluid_cell(particle.current.xyz);
    float alpha=cell<0?0.0:max(0.0,min(0.85,min(particle.current.w*2.0,(particle.previous.w-particle.current.w)*1.5)));
    ivec2 texel=ivec2(int(index)%params.rendering.x,int(index)/params.rendering.x);
    imageStore(head_image,texel,vec4(particle.current.xyz,cell<0?20.0:temperature_data[cell]));
    imageStore(previous_image,texel,vec4(particle.previous.xyz,safe_tail?alpha:-alpha));
    particles[index]=particle;
}
