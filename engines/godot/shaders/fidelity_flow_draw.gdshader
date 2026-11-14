shader_type spatial;
render_mode unshaded, cull_disabled, skip_vertex_transform, fog_disabled, depth_draw_never;
uniform sampler2D head_state : filter_nearest, repeat_disable;
uniform sampler2D previous_state : filter_nearest, repeat_disable;
uniform int state_width=256;
uniform vec2 temperature_range=vec2(20.0,45.0);
varying vec3 tint;
varying float opacity;
varying vec2 local_uv;
varying flat int is_tail;
vec3 world_point(vec3 plan) { return vec3(plan.x,plan.z,-plan.y); }
vec3 hsv_rgb(vec3 hsv) {
    vec3 p=abs(fract(hsv.xxx+vec3(0.0,2.0/3.0,1.0/3.0))*6.0-3.0);
    return hsv.z*mix(vec3(1.0),clamp(p-1.0,0.0,1.0),hsv.y);
}
void vertex() {
    ivec2 texel=ivec2(INSTANCE_ID%state_width,INSTANCE_ID/state_width);
    vec4 head=texelFetch(head_state,texel,0);
    vec4 previous=texelFetch(previous_state,texel,0);
    vec3 end_view=(VIEW_MATRIX*vec4(world_point(head.xyz),1.0)).xyz;
    vec3 start_view=(VIEW_MATRIX*vec4(world_point(previous.xyz),1.0)).xyz;
    float fraction=clamp((head.w-temperature_range.x)/max(0.1,temperature_range.y-temperature_range.x),0.0,1.0);
    tint=hsv_rgb(vec3((1.0-fraction)*0.667,0.95,1.0));
    is_tail=UV.x>1.5?1:0;
    local_uv=vec2(UV.x-(is_tail==1?2.0:0.0),UV.y);
    if(is_tail==0) {
        VERTEX=end_view+vec3((local_uv-vec2(0.5))*0.024,0.0);
        opacity=abs(previous.w);
    } else {
        vec2 delta=end_view.xy-start_view.xy;
        float length_=length(delta);
        vec2 right=length_>1e-8?vec2(-delta.y,delta.x)/length_:vec2(0.0);
        VERTEX=mix(start_view,end_view,local_uv.y)+vec3(right*(local_uv.x-0.5)*0.007,0.0);
        opacity=length_>1e-8?max(0.0,previous.w)*0.6*local_uv.y:0.0;
    }
}
void fragment() {
    ALBEDO=tint;
    ALPHA=opacity*(is_tail==0?1.0-smoothstep(0.18,0.5,length(local_uv-vec2(0.5))):1.0);
}
